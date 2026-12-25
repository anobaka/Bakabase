using Bakabase.InsideWorld.Models.Constants;
using Bakabase.Modules.Preference.Components;
using Bakabase.Modules.Preference.Models;
using FluentAssertions;
using Microsoft.VisualStudio.TestTools.UnitTesting;
using SixLabors.ImageSharp;
using SixLabors.ImageSharp.PixelFormats;

namespace Bakabase.Modules.Preference.Tests;

[TestClass]
public class PreferenceEngineTests
{
    [TestMethod]
    public void ExtractFromTitle_ParsesFirstBracketCreator_NormalizesWaveDash_AndExtractsSeriesStem()
    {
        var (creators, stem, tokens) = PreferenceTextTokenizer.ExtractFromTitle(
            "(C105) [Studio Alpha (Sakura)] 魔法少女〜外伝〜 Vol.3 [中国翻訳] [DL版].zip");

        creators.Should().Contain("Studio Alpha");
        creators.Should().Contain("Sakura");
        stem.Should().Be("魔法少女~外伝~");
        tokens.Select(t => t.Key).Should().Contain("anc:creator:studio alpha");
        tokens.Select(t => t.Key).Should().Contain("anc:creator:sakura");
        tokens.Select(t => t.Key).Should().Contain("anc:series:魔法少女~外伝~");
    }

    [TestMethod]
    public void VisionEncoder_ProducesL2NormalizedVector_AndDistinguishesDistinctStyles()
    {
        using var warmVibrant = new Image<Rgba32>(64, 64, new Rgba32(235, 65, 110));
        using var warmVariant = new Image<Rgba32>(64, 64, new Rgba32(225, 80, 120));
        using var coolMuted = new Image<Rgba32>(64, 64, new Rgba32(35, 55, 145));

        var v1 = PreferenceVisionEncoder.EncodeImage(warmVibrant);
        var v2 = PreferenceVisionEncoder.EncodeImage(warmVariant);
        var v3 = PreferenceVisionEncoder.EncodeImage(coolMuted);

        v1.Length.Should().Be(PreferenceVisionEncoder.VectorDim);
        var norm = Math.Sqrt(v1.Sum(x => (double)x * x));
        norm.Should().BeApproximately(1.0, 1e-3);

        var simSameStyle = PreferenceVisionEncoder.CosineSimilarity(v1, v2);
        var simDiffStyle = PreferenceVisionEncoder.CosineSimilarity(v1, v3);
        simSameStyle.Should().BeGreaterThan(simDiffStyle + 0.25f);
    }

    [TestMethod]
    public void TrainAndCalibrate_SeparatesPositivesFromNegatives_AndPromotesCreatorAnchor()
    {
        using var likedImg = new Image<Rgba32>(48, 48, new Rgba32(240, 80, 130));
        using var dislikedImg = new Image<Rgba32>(48, 48, new Rgba32(30, 40, 50));
        var posVec = PreferenceVisionEncoder.EncodeImage(likedImg);
        var negVec = PreferenceVisionEncoder.EncodeImage(dislikedImg);

        var samples = new List<PreferenceTrainingSample>();
        for (var i = 0; i < 6; i++)
        {
            samples.Add(new PreferenceTrainingSample
            {
                SampleId = $"pos-{i}",
                IsPositive = true,
                CoverVector = posVec,
                Features = new Dictionary<string, string>
                {
                    ["anc:creator:fav_artist"] = "作者/社团: fav_artist",
                    ["prop:3:10:pure_love"] = "标签: pure_love",
                }
            });
        }

        for (var i = 0; i < 6; i++)
        {
            samples.Add(new PreferenceTrainingSample
            {
                SampleId = $"neg-{i}",
                IsPositive = false,
                CoverVector = negVec,
                Features = new Dictionary<string, string>
                {
                    ["prop:3:10:western_3d"] = "标签: western_3d",
                }
            });
        }

        var (model, thresholds, anchors) = PreferenceScoringEngine.TrainAndCalibrate(samples, null);

        anchors.Should().Contain(a => a.Key == "anc:creator:fav_artist" && a.AlwaysRecommend);
        thresholds.StronglyRecommended.Should().BeGreaterThan(thresholds.Recommended);
        thresholds.Recommended.Should().BeGreaterThan(thresholds.Maybe);

        var evalLiked = PreferenceScoringEngine.Evaluate(
            model,
            thresholds,
            anchors,
            new PreferenceExtractedFeatures
            {
                CoverVector = posVec,
                FeatureLabels = new Dictionary<string, string>
                {
                    ["anc:creator:fav_artist"] = "作者/社团: fav_artist",
                    ["prop:3:10:pure_love"] = "标签: pure_love",
                }
            });

        var evalDisliked = PreferenceScoringEngine.Evaluate(
            model,
            thresholds,
            anchors,
            new PreferenceExtractedFeatures
            {
                CoverVector = negVec,
                FeatureLabels = new Dictionary<string, string>
                {
                    ["prop:3:10:western_3d"] = "标签: western_3d",
                }
            });

        evalLiked.Score.Should().BeGreaterThan(evalDisliked.Score + 40m);
        evalLiked.Tier.Should().Be(PreferenceTier.StronglyRecommended);
        evalDisliked.Tier.Should().Be(PreferenceTier.Low);
    }

    [TestMethod]
    public void IgnoreCoverStyle_ExemptsCoverFromVisualExemplarBank_WhileLearningAnchor()
    {
        using var badCover = new Image<Rgba32>(48, 48, new Rgba32(25, 35, 45));
        var badVec = PreferenceVisionEncoder.EncodeImage(badCover);

        var samples = new List<PreferenceTrainingSample>
        {
            new()
            {
                SampleId = "p1",
                IsPositive = true,
                IgnoreCoverStyle = true,
                CoverVector = badVec,
                Features = new Dictionary<string, string> { ["anc:series:beloved_series"] = "系列: beloved_series" }
            },
            new()
            {
                SampleId = "n1",
                IsPositive = false,
                CoverVector = badVec,
                Features = new Dictionary<string, string> { ["tkw:filler"] = "关键词: filler" }
            }
        };

        var (model, _, _) = PreferenceScoringEngine.TrainAndCalibrate(samples, null);
        model.PosExemplars.Should().BeEmpty("IgnoreCoverStyle must prevent the cover vector from entering the positive exemplar bank");
        model.FeatureWeights["anc:series:beloved_series"].Should().BeGreaterThan(0f);
    }

    [TestMethod]
    public void Evaluate_DetectsInnerPageDivergence_WhenInnerVectorMatchesNegativeStyle()
    {
        using var attractiveCover = new Image<Rgba32>(48, 48, new Rgba32(240, 85, 135));
        using var brokenInner = new Image<Rgba32>(48, 48, new Rgba32(20, 30, 35));
        var goodVec = PreferenceVisionEncoder.EncodeImage(attractiveCover);
        var badVec = PreferenceVisionEncoder.EncodeImage(brokenInner);

        var samples = new List<PreferenceTrainingSample>
        {
            new() { SampleId = "p1", IsPositive = true, CoverVector = goodVec },
            new() { SampleId = "p2", IsPositive = true, CoverVector = goodVec },
            new() { SampleId = "n1", IsPositive = false, CoverVector = badVec },
            new() { SampleId = "n2", IsPositive = false, CoverVector = badVec },
        };

        var (model, thresholds, anchors) = PreferenceScoringEngine.TrainAndCalibrate(samples, null);
        var eval = PreferenceScoringEngine.Evaluate(
            model,
            thresholds,
            anchors,
            new PreferenceExtractedFeatures
            {
                CoverVector = goodVec,
                InnerVector = badVec,
            },
            enableInnerDivergenceCheck: true);

        eval.InnerDivergence.Should().BeTrue();
        eval.Reasons.Should().Contain(r => r.Code == "vis:inner_divergence");
    }
}
