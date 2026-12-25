using System;
using Bakabase.Abstractions.Components.Tasks;
using Microsoft.VisualStudio.TestTools.UnitTesting;

namespace Bakabase.Tests;

[TestClass]
public class BTaskTimingTests
{
    [TestMethod]
    public void CountsDownMonotonicallyWhenPercentagePlateaus()
    {
        var total = BTaskHandler.ComputeUpdatedTotalDuration(
            previousEstimatedTotal: null,
            previousPercentage: 0,
            previousElapsed: TimeSpan.Zero,
            currentPercentage: 10,
            currentElapsed: TimeSpan.FromSeconds(10));

        Assert.AreEqual(TimeSpan.FromSeconds(100), total);

        var r10 = BTaskHandler.ComputeRemainingTime(total, TimeSpan.FromSeconds(10));
        var r11 = BTaskHandler.ComputeRemainingTime(total, TimeSpan.FromSeconds(11));
        var r15 = BTaskHandler.ComputeRemainingTime(total, TimeSpan.FromSeconds(15));

        Assert.AreEqual(TimeSpan.FromSeconds(90), r10);
        Assert.AreEqual(TimeSpan.FromSeconds(89), r11);
        Assert.AreEqual(TimeSpan.FromSeconds(85), r15);
    }

    [TestMethod]
    public void ClampsRemainingTimeAtZeroWhenStepOutlastsEstimate()
    {
        var total = BTaskHandler.ComputeUpdatedTotalDuration(
            null, 0, TimeSpan.Zero, 50, TimeSpan.FromSeconds(20));

        Assert.AreEqual(TimeSpan.FromSeconds(40), total);
        Assert.AreEqual(TimeSpan.Zero, BTaskHandler.ComputeRemainingTime(total, TimeSpan.FromSeconds(45)));
    }

    [TestMethod]
    public void SmoothsTotalDurationWithoutWildJumpsWhenPaceChanges()
    {
        var total1 = BTaskHandler.ComputeUpdatedTotalDuration(
            null, 0, TimeSpan.Zero, 10, TimeSpan.FromSeconds(10));
        Assert.AreEqual(TimeSpan.FromSeconds(100), total1);

        // Next 10% takes 20s instead of 10s -> cumulative 150s, recent 190s, smoothed between 100s and 164s.
        var total2 = BTaskHandler.ComputeUpdatedTotalDuration(
            total1, 10, TimeSpan.FromSeconds(10), 20, TimeSpan.FromSeconds(30));

        Assert.IsNotNull(total2);
        Assert.IsTrue(total2.Value > TimeSpan.FromSeconds(110) && total2.Value < TimeSpan.FromSeconds(145),
            $"Expected smoothed total between 110s and 145s, got {total2.Value.TotalSeconds:F1}s");
    }

    [TestMethod]
    public void ClearsEstimateAtZeroAndHundredPercent()
    {
        Assert.IsNull(BTaskHandler.ComputeUpdatedTotalDuration(
            TimeSpan.FromSeconds(100), 10, TimeSpan.FromSeconds(10), 0, TimeSpan.FromSeconds(10)));
        Assert.IsNull(BTaskHandler.ComputeUpdatedTotalDuration(
            TimeSpan.FromSeconds(100), 99, TimeSpan.FromSeconds(99), 100, TimeSpan.FromSeconds(100)));
    }
}
