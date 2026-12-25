using Bakabase.InsideWorld.Models.Constants;
using Bakabase.Modules.Preference.Models;

namespace Bakabase.Modules.Preference.Components;

public sealed class PreferenceTrainingSample
{
    public string SampleId { get; init; } = string.Empty;
    public bool IsPositive { get; init; }
    public float SampleWeight { get; init; } = 1.0f;
    public bool IgnoreCoverStyle { get; init; }
    public float[]? CoverVector { get; init; }
    public Dictionary<string, string> Features { get; init; } = new(StringComparer.Ordinal);
}

public sealed record PreferenceEvaluationOutput(
    decimal Score,
    PreferenceTier Tier,
    bool InnerDivergence,
    List<PreferenceReasonItem> Reasons);

public static class PreferenceScoringEngine
{
    private const int MaxExemplars = 64;

    public static (PreferenceModelSnapshot Model, PreferenceThresholds Thresholds, List<PreferenceAnchorEntry> UpdatedAnchors) TrainAndCalibrate(
        IReadOnlyList<PreferenceTrainingSample> samples,
        IReadOnlyList<PreferenceAnchorEntry>? existingAnchors)
    {
        var manualAnchors = (existingAnchors ?? [])
            .ToDictionary(a => a.Key, a => a, StringComparer.OrdinalIgnoreCase);

        var posSamples = samples.Where(s => s.IsPositive).ToList();
        var negSamples = samples.Where(s => !s.IsPositive).ToList();

        // 1. Update & auto-promote Favorite Creators / Series / Uploaders via Wilson lower-bound
        var anchorStats = new Dictionary<string, (double Pos, double Neg, string Label, string Kind)>(StringComparer.OrdinalIgnoreCase);
        foreach (var s in samples)
        {
            foreach (var (key, label) in s.Features)
            {
                if (!key.StartsWith("anc:", StringComparison.Ordinal)) continue;
                var kind = key.StartsWith("anc:creator:", StringComparison.Ordinal) ? "creator"
                    : key.StartsWith("anc:series:", StringComparison.Ordinal) ? "series"
                    : "uploader";
                anchorStats.TryGetValue(key, out var cur);
                if (s.IsPositive) cur.Pos += s.SampleWeight;
                else cur.Neg += s.SampleWeight;
                cur.Label = string.IsNullOrEmpty(cur.Label) ? label : cur.Label;
                cur.Kind = kind;
                anchorStats[key] = cur;
            }
        }

        var updatedAnchors = new List<PreferenceAnchorEntry>();
        foreach (var (key, stat) in anchorStats)
        {
            var posInt = (int)Math.Round(stat.Pos);
            var negInt = (int)Math.Round(stat.Neg);
            if (manualAnchors.TryGetValue(key, out var existing))
            {
                updatedAnchors.Add(existing with
                {
                    PositiveCount = Math.Max(existing.PositiveCount, posInt),
                    NegativeCount = Math.Max(existing.NegativeCount, negInt),
                });
                manualAnchors.Remove(key);
                continue;
            }

            var wilson = PreferenceTextTokenizer.WilsonLowerBound(stat.Pos, stat.Neg);
            if (stat.Pos >= 2.8 && wilson >= 0.58)
            {
                updatedAnchors.Add(new PreferenceAnchorEntry
                {
                    Key = key,
                    DisplayLabel = stat.Label,
                    Kind = stat.Kind,
                    AlwaysRecommend = true,
                    PositiveCount = posInt,
                    NegativeCount = negInt,
                    IsManual = false,
                });
            }
        }

        // Keep remaining manual anchors untouched
        updatedAnchors.AddRange(manualAnchors.Values);
        updatedAnchors = updatedAnchors
            .OrderByDescending(a => a.AlwaysRecommend)
            .ThenByDescending(a => a.PositiveCount - a.NegativeCount)
            .Take(120)
            .ToList();

        var fullModel = FitModelCore(samples);

        // 2. 3-Fold Out-of-Fold Quantile Threshold Calibration (decouples continuous model from display tiers!)
        var thresholds = new PreferenceThresholds();
        if (posSamples.Count >= 6 && negSamples.Count >= 3)
        {
            var oofPositiveScores = new List<decimal>(posSamples.Count);
            const int folds = 3;
            for (var fold = 0; fold < folds; fold++)
            {
                var trainFold = new List<PreferenceTrainingSample>(samples.Count);
                var valPosFold = new List<PreferenceTrainingSample>();
                for (var idx = 0; idx < samples.Count; idx++)
                {
                    if (idx % folds == fold && samples[idx].IsPositive)
                    {
                        valPosFold.Add(samples[idx]);
                    }
                    else if (idx % folds != fold)
                    {
                        trainFold.Add(samples[idx]);
                    }
                }

                if (trainFold.Count(x => x.IsPositive) < 2 || trainFold.Count(x => !x.IsPositive) < 1)
                {
                    continue;
                }

                var foldModel = FitModelCore(trainFold);
                foreach (var vp in valPosFold)
                {
                    var eval = Evaluate(
                        foldModel,
                        thresholds,
                        updatedAnchors,
                        new PreferenceExtractedFeatures
                        {
                            CoverVector = vp.CoverVector,
                            FeatureLabels = vp.Features,
                        });
                    oofPositiveScores.Add(eval.Score);
                }
            }

            if (oofPositiveScores.Count >= 4)
            {
                oofPositiveScores.Sort();
                // L5/Maybe covers ~95% of true positives (recall-first), Recommended covers ~75%, StronglyRecommended covers top ~38%
                var maybeCut = Quantile(oofPositiveScores, 0.06);
                var recCut = Quantile(oofPositiveScores, 0.28);
                var topCut = Quantile(oofPositiveScores, 0.62);

                thresholds = new PreferenceThresholds
                {
                    Maybe = Math.Clamp(Math.Round(maybeCut, 1), 22m, 55m),
                    Recommended = Math.Clamp(Math.Round(Math.Max(recCut, maybeCut + 8m), 1), 38m, 75m),
                    StronglyRecommended = Math.Clamp(Math.Round(Math.Max(topCut, Math.Max(recCut, maybeCut + 8m) + 10m), 1), 55m, 90m),
                };
            }
        }

        return (fullModel, thresholds, updatedAnchors);
    }

    private static PreferenceModelSnapshot FitModelCore(IReadOnlyList<PreferenceTrainingSample> samples)
    {
        var snapshot = new PreferenceModelSnapshot
        {
            Version = $"v1-{DateTime.UtcNow.Ticks}",
            PositiveSampleCount = samples.Count(s => s.IsPositive),
            NegativeSampleCount = samples.Count(s => !s.IsPositive),
        };

        if (samples.Count == 0) return snapshot;

        // Visual memory bank & centroids (excluding IgnoreCoverStyle samples from positive visual space!)
        var posVecs = samples
            .Where(s => s.IsPositive && !s.IgnoreCoverStyle && s.CoverVector is { Length: PreferenceVisionEncoder.VectorDim })
            .Select(s => s.CoverVector!)
            .ToList();
        var negVecs = samples
            .Where(s => !s.IsPositive && s.CoverVector is { Length: PreferenceVisionEncoder.VectorDim })
            .Select(s => s.CoverVector!)
            .ToList();

        snapshot.PosCentroid = ComputeCentroid(posVecs);
        snapshot.NegCentroid = ComputeCentroid(negVecs);
        snapshot.PosExemplars = SelectDiverseExemplars(posVecs, MaxExemplars);
        snapshot.NegExemplars = SelectDiverseExemplars(negVecs, MaxExemplars);

        // Joint L2-regularized balanced online logistic regression over sparse features
        var totalPosWeight = Math.Max(1.0, samples.Where(s => s.IsPositive).Sum(s => (double)s.SampleWeight));
        var totalNegWeight = Math.Max(1.0, samples.Where(s => !s.IsPositive).Sum(s => (double)s.SampleWeight));
        var posClassScale = (float)(0.5 * (totalPosWeight + totalNegWeight) / totalPosWeight);
        var negClassScale = (float)(0.5 * (totalPosWeight + totalNegWeight) / totalNegWeight);

        var weights = new Dictionary<string, float>(StringComparer.Ordinal);
        var labels = new Dictionary<string, string>(StringComparer.Ordinal);
        foreach (var s in samples)
        {
            foreach (var (k, lbl) in s.Features)
            {
                if (!labels.ContainsKey(k)) labels[k] = lbl;
                if (!weights.ContainsKey(k)) weights[k] = 0f;
            }
        }

        float bias = 0f;
        const int epochs = 18;
        const float baseLr = 0.22f;
        const float l2Lambda = 0.035f;

        for (var ep = 0; ep < epochs; ep++)
        {
            var lr = baseLr / (1f + 0.12f * ep);
            foreach (var s in samples)
            {
                var y = s.IsPositive ? 1f : 0f;
                var wSample = s.SampleWeight * (s.IsPositive ? posClassScale : negClassScale);

                var logit = bias;
                var featScale = 1f / MathF.Sqrt(Math.Max(1, s.Features.Count));
                foreach (var k in s.Features.Keys)
                {
                    if (weights.TryGetValue(k, out var fw)) logit += fw * featScale;
                }

                // Include visual margin during joint fitting so collinear tags don't double-count visual score
                if (!s.IgnoreCoverStyle && s.CoverVector != null)
                {
                    var visDelta = ComputeVisualLogit(s.CoverVector, snapshot);
                    logit += visDelta * 0.65f;
                }

                var pred = Sigmoid(logit);
                var err = (y - pred) * wSample;

                bias = bias * (1f - lr * 0.01f) + lr * 0.25f * err;
                foreach (var k in s.Features.Keys)
                {
                    var cur = weights[k];
                    weights[k] = cur * (1f - lr * l2Lambda) + lr * err * featScale;
                }
            }
        }

        // Prune near-zero weights to keep snapshot compact
        foreach (var (k, v) in weights)
        {
            if (MathF.Abs(v) >= 0.015f)
            {
                snapshot.FeatureWeights[k] = v;
                if (labels.TryGetValue(k, out var lbl)) snapshot.FeatureLabels[k] = lbl;
            }
        }

        snapshot.Bias = Math.Clamp(bias, -2.5f, 2.5f);
        snapshot.VisualWeight = posVecs.Count >= 2 ? 1.85f : 1.0f;
        return snapshot;
    }

    public static PreferenceEvaluationOutput Evaluate(
        PreferenceModelSnapshot model,
        PreferenceThresholds thresholds,
        IReadOnlyList<PreferenceAnchorEntry>? anchors,
        PreferenceExtractedFeatures input,
        bool enableInnerDivergenceCheck = false)
    {
        var reasons = new List<PreferenceReasonItem>();
        var activeAnchors = (anchors ?? [])
            .Where(a => a.AlwaysRecommend)
            .ToDictionary(a => a.Key, a => a, StringComparer.OrdinalIgnoreCase);

        // Cold-start neutral output when model has zero samples and zero manual anchors
        if (model.PositiveSampleCount == 0 && model.NegativeSampleCount == 0 && activeAnchors.Count == 0)
        {
            return new PreferenceEvaluationOutput(50m, PreferenceTier.Recommended, false, reasons);
        }

        float logit = model.Bias;
        var innerDivergence = false;

        // 1. Visual channel (Cover + optional Inner-Page pooling & divergence check)
        if (input.CoverVector is { Length: PreferenceVisionEncoder.VectorDim })
        {
            var coverVisLogit = ComputeVisualLogit(input.CoverVector, model) * model.VisualWeight;
            var effectiveVisLogit = coverVisLogit;

            if (input.InnerVector is { Length: PreferenceVisionEncoder.VectorDim })
            {
                var innerVisLogit = ComputeVisualLogit(input.InnerVector, model) * model.VisualWeight;
                effectiveVisLogit = 0.62f * coverVisLogit + 0.38f * innerVisLogit;
                if (enableInnerDivergenceCheck && (coverVisLogit - innerVisLogit) > 0.75f)
                {
                    innerDivergence = true;
                    effectiveVisLogit -= 0.55f;
                    reasons.Add(new PreferenceReasonItem
                    {
                        Code = "vis:inner_divergence",
                        Label = "封面与内页内容差异较大",
                        Delta = -16m,
                        Kind = "inner_divergence",
                    });
                }
            }

            logit += effectiveVisLogit;
            if (MathF.Abs(effectiveVisLogit) >= 0.14f)
            {
                var visDeltaPts = Math.Round((decimal)(effectiveVisLogit * 18f), 1);
                reasons.Add(new PreferenceReasonItem
                {
                    Code = "vis:style",
                    Label = effectiveVisLogit > 0 ? "封面与画面风格契合喜好" : "画面风格与日常偏好差异较大",
                    Delta = visDeltaPts,
                    Kind = "visual",
                });
            }
        }

        // 2. Joint L2 feature weights (Properties, Tags, Title tokens, Creator/Series weights)
        var featScale = 1f / MathF.Sqrt(Math.Max(1, input.FeatureLabels.Count));
        var featureContribs = new List<(string Key, string Label, float Contrib)>();
        PreferenceAnchorEntry? matchedStrongAnchor = null;

        foreach (var (key, label) in input.FeatureLabels)
        {
            if (activeAnchors.TryGetValue(key, out var anc))
            {
                matchedStrongAnchor ??= anc;
            }

            if (model.FeatureWeights.TryGetValue(key, out var fw))
            {
                var c = fw * featScale;
                logit += c;
                if (MathF.Abs(c) >= 0.06f)
                {
                    featureContribs.Add((key, label, c));
                }
            }
        }

        foreach (var fc in featureContribs.OrderByDescending(x => MathF.Abs(x.Contrib)).Take(4))
        {
            reasons.Add(new PreferenceReasonItem
            {
                Code = fc.Key,
                Label = fc.Label,
                Delta = Math.Round((decimal)(fc.Contrib * 22f), 1),
                Kind = fc.Key.StartsWith("anc:", StringComparison.Ordinal) ? "anchor"
                    : fc.Key.StartsWith("prop:", StringComparison.Ordinal) ? "property"
                    : "title",
            });
        }

        var baseProb = Sigmoid(logit);

        // 3. Noisy-OR fusion for active Favorite Creators / Series ("始终推荐")
        if (matchedStrongAnchor != null)
        {
            const float anchorBoostProb = 0.72f;
            baseProb = 1f - (1f - baseProb) * (1f - anchorBoostProb);
            reasons.Insert(0, new PreferenceReasonItem
            {
                Code = matchedStrongAnchor.Key,
                Label = $"常看项（始终推荐）：{matchedStrongAnchor.DisplayLabel}",
                Delta = 28m,
                Kind = "anchor",
            });
        }

        var finalScore = Math.Clamp(Math.Round((decimal)(baseProb * 100f), 1), 1m, 99m);
        var tier = thresholds.Classify(finalScore);

        var dedupedReasons = reasons
            .GroupBy(r => r.Code, StringComparer.OrdinalIgnoreCase)
            .Select(g => g.First())
            .OrderByDescending(r => Math.Abs(r.Delta))
            .Take(5)
            .ToList();

        return new PreferenceEvaluationOutput(finalScore, tier, innerDivergence, dedupedReasons);
    }

    private static float ComputeVisualLogit(float[] vec, PreferenceModelSnapshot model)
    {
        float posSim = 0f;
        if (model.PosExemplars.Count > 0)
        {
            // Top-3 k-NN max/mean similarity against positive exemplar bank
            float best1 = -1f, best2 = -1f, best3 = -1f;
            foreach (var ex in model.PosExemplars)
            {
                var s = PreferenceVisionEncoder.CosineSimilarity(vec, ex);
                if (s > best1) { best3 = best2; best2 = best1; best1 = s; }
                else if (s > best2) { best3 = best2; best2 = s; }
                else if (s > best3) { best3 = s; }
            }
            var cnt = Math.Min(3, model.PosExemplars.Count);
            posSim = cnt == 1 ? best1 : cnt == 2 ? (0.6f * best1 + 0.4f * best2) : (0.5f * best1 + 0.3f * best2 + 0.2f * best3);
        }
        else if (model.PosCentroid != null)
        {
            posSim = PreferenceVisionEncoder.CosineSimilarity(vec, model.PosCentroid);
        }

        float negSim = 0f;
        if (model.NegExemplars.Count > 0)
        {
            float best1 = -1f, best2 = -1f;
            foreach (var ex in model.NegExemplars)
            {
                var s = PreferenceVisionEncoder.CosineSimilarity(vec, ex);
                if (s > best1) { best2 = best1; best1 = s; }
                else if (s > best2) { best2 = s; }
            }
            negSim = model.NegExemplars.Count == 1 ? best1 : (0.65f * best1 + 0.35f * best2);
        }
        else if (model.NegCentroid != null)
        {
            negSim = PreferenceVisionEncoder.CosineSimilarity(vec, model.NegCentroid);
        }

        if (model.PosExemplars.Count == 0 && model.NegExemplars.Count == 0) return 0f;
        if (model.NegExemplars.Count == 0) return (posSim - 0.45f) * 2.4f;
        if (model.PosExemplars.Count == 0) return -(negSim - 0.45f) * 2.2f;
        return (posSim - negSim) * 3.1f;
    }

    private static float[]? ComputeCentroid(IReadOnlyList<float[]> vectors)
    {
        if (vectors.Count == 0) return null;
        var dim = vectors[0].Length;
        var avg = new float[dim];
        foreach (var v in vectors)
        {
            for (var i = 0; i < dim; i++) avg[i] += v[i];
        }
        PreferenceVisionEncoder.NormalizeL2(avg);
        return avg;
    }

    private static List<float[]> SelectDiverseExemplars(IReadOnlyList<float[]> vectors, int maxCount)
    {
        if (vectors.Count <= maxCount) return vectors.ToList();
        // Farthest-point greedy subsampling so exemplar bank covers diverse styles within user's taste
        var chosen = new List<float[]>(maxCount) { vectors[0] };
        var minSimToChosen = new float[vectors.Count];
        Array.Fill(minSimToChosen, -1f);

        for (var i = 0; i < vectors.Count; i++)
        {
            minSimToChosen[i] = PreferenceVisionEncoder.CosineSimilarity(vectors[i], chosen[0]);
        }

        while (chosen.Count < maxCount)
        {
            var bestIdx = -1;
            var lowestMaxSim = float.MaxValue;
            for (var i = 0; i < vectors.Count; i++)
            {
                if (minSimToChosen[i] < lowestMaxSim)
                {
                    lowestMaxSim = minSimToChosen[i];
                    bestIdx = i;
                }
            }

            if (bestIdx < 0 || lowestMaxSim > 0.985f) break;
            var next = vectors[bestIdx];
            chosen.Add(next);
            for (var i = 0; i < vectors.Count; i++)
            {
                var sim = PreferenceVisionEncoder.CosineSimilarity(vectors[i], next);
                if (sim > minSimToChosen[i]) minSimToChosen[i] = sim;
            }
        }

        return chosen;
    }

    private static float Sigmoid(float x)
    {
        if (x >= 16f) return 0.9999999f;
        if (x <= -16f) return 0.0000001f;
        return 1f / (1f + MathF.Exp(-x));
    }

    private static decimal Quantile(IReadOnlyList<decimal> sorted, double q)
    {
        if (sorted.Count == 0) return 50m;
        if (sorted.Count == 1) return sorted[0];
        var pos = Math.Clamp(q, 0.0, 1.0) * (sorted.Count - 1);
        var lo = (int)Math.Floor(pos);
        var hi = (int)Math.Ceiling(pos);
        if (lo == hi) return sorted[lo];
        var frac = (decimal)(pos - lo);
        return sorted[lo] * (1m - frac) + sorted[hi] * frac;
    }
}
