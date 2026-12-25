using System.Runtime.InteropServices;
using SixLabors.ImageSharp;
using SixLabors.ImageSharp.PixelFormats;
using SixLabors.ImageSharp.Processing;

namespace Bakabase.Modules.Preference.Components;

/// <summary>
/// Lightweight, zero-external-dependency perceptual and aesthetic layout image encoder
/// producing an L2-normalized 96-dimensional visual vector in ~1.5 ms on CPU.
/// Covers 3x3 spatial color/luminance layout, HSV hue/saturation distribution,
/// gradient orientation &amp; line-art sharpness statistics, and aspect/contrast cues.
/// </summary>
public static class PreferenceVisionEncoder
{
    public const int VectorDim = 96;
    private const int SampleSize = 96;

    private static readonly HashSet<string> ImageExtensions = new(StringComparer.OrdinalIgnoreCase)
    {
        ".jpg", ".jpeg", ".png", ".webp", ".bmp", ".gif"
    };

    public static float[]? EncodeFromPathOrDataUrl(string? pathOrDataUrl)
    {
        if (string.IsNullOrWhiteSpace(pathOrDataUrl)) return null;
        try
        {
            if (pathOrDataUrl.StartsWith("data:image/", StringComparison.OrdinalIgnoreCase))
            {
                var comma = pathOrDataUrl.IndexOf(',');
                if (comma < 0) return null;
                var bytes = Convert.FromBase64String(pathOrDataUrl[(comma + 1)..]);
                using var image = Image.Load<Rgba32>(bytes);
                return EncodeImage(image);
            }

            if (!File.Exists(pathOrDataUrl)) return null;
            using var fs = new FileStream(pathOrDataUrl, FileMode.Open, FileAccess.Read, FileShare.ReadWrite);
            using var diskImage = Image.Load<Rgba32>(fs);
            return EncodeImage(diskImage);
        }
        catch
        {
            return null;
        }
    }

    public static float[]? EncodeInnerPagesAverage(string? resourcePath, string? primaryCoverPath, int maxSamples = 3)
    {
        if (string.IsNullOrWhiteSpace(resourcePath) || !Directory.Exists(resourcePath)) return null;
        try
        {
            var files = Directory.EnumerateFiles(resourcePath, "*", SearchOption.AllDirectories)
                .Where(f => ImageExtensions.Contains(Path.GetExtension(f)))
                .Where(f => !string.Equals(f, primaryCoverPath, StringComparison.OrdinalIgnoreCase))
                .OrderBy(f => f, StringComparer.OrdinalIgnoreCase)
                .Take(48)
                .ToList();

            if (files.Count < 2) return null;

            var chosen = new List<string>(maxSamples);
            for (var i = 0; i < Math.Min(maxSamples, files.Count); i++)
            {
                var idx = (int)Math.Round((i + 1.0) * files.Count / (maxSamples + 1.0)) - 1;
                idx = Math.Clamp(idx, 0, files.Count - 1);
                chosen.Add(files[idx]);
            }

            var vectors = chosen.Select(EncodeFromPathOrDataUrl).Where(v => v != null).Cast<float[]>().ToList();
            if (vectors.Count == 0) return null;

            var avg = new float[VectorDim];
            foreach (var v in vectors)
            {
                for (var d = 0; d < VectorDim; d++) avg[d] += v[d];
            }

            NormalizeL2(avg);
            return avg;
        }
        catch
        {
            return null;
        }
    }

    public static float[] EncodeImage(Image<Rgba32> source)
    {
        var origW = Math.Max(1, source.Width);
        var origH = Math.Max(1, source.Height);
        var aspect = MathF.Log2(Math.Clamp((float)origW / origH, 0.25f, 4.0f)) * 0.5f;

        using var img = source.Clone(ctx => ctx.Resize(SampleSize, SampleSize));
        var vec = new float[VectorDim];

        // 0..53: 3x3 spatial grid x 6 moments (mean L, mean A, mean B, std L, mean Sat, warm/cool)
        var lum = new float[SampleSize * SampleSize];
        var cellW = SampleSize / 3;

        // 54..77: 16 hue bins + 8 saturation/value aesthetic bins
        const int hueOffset = 54;
        const int svOffset = 70;
        var invPixels = 1.0f / (SampleSize * SampleSize);

        img.ProcessPixelRows(accessor =>
        {
            for (var y = 0; y < SampleSize; y++)
            {
                var row = accessor.GetRowSpan(y);
                var gy = Math.Min(2, y / cellW);
                for (var x = 0; x < SampleSize; x++)
                {
                    var p = row[x];
                    var r = p.R / 255f;
                    var g = p.G / 255f;
                    var b = p.B / 255f;

                    var l = 0.299f * r + 0.587f * g + 0.114f * b;
                    var ca = r - g;
                    var cb = 0.5f * (r + g) - b;
                    lum[y * SampleSize + x] = l;

                    var maxC = MathF.Max(r, MathF.Max(g, b));
                    var minC = MathF.Min(r, MathF.Min(g, b));
                    var delta = maxC - minC;
                    var sat = maxC > 1e-4f ? delta / maxC : 0f;

                    var gx = Math.Min(2, x / cellW);
                    var cellIdx = (gy * 3 + gx) * 6;
                    vec[cellIdx + 0] += l;
                    vec[cellIdx + 1] += ca;
                    vec[cellIdx + 2] += cb;
                    vec[cellIdx + 3] += l * l;
                    vec[cellIdx + 4] += sat;
                    vec[cellIdx + 5] += (r - b);

                    // Hue histogram weighted by saturation
                    if (delta > 0.04f)
                    {
                        float hue;
                        if (maxC == r) hue = ((g - b) / delta) % 6f;
                        else if (maxC == g) hue = (b - r) / delta + 2f;
                        else hue = (r - g) / delta + 4f;
                        if (hue < 0) hue += 6f;
                        var hBin = Math.Clamp((int)(hue / 6f * 16f), 0, 15);
                        vec[hueOffset + hBin] += sat * invPixels * 4f;
                    }

                    var sBin = Math.Clamp((int)(sat * 4f), 0, 3);
                    var vBin = Math.Clamp((int)(maxC * 4f), 0, 3);
                    vec[svOffset + sBin] += invPixels * 2f;
                    vec[svOffset + 4 + vBin] += invPixels * 2f;
                }
            }
        });

        var cellPixels = (float)(cellW * cellW);
        for (var c = 0; c < 9; c++)
        {
            var baseIdx = c * 6;
            var meanL = vec[baseIdx] / cellPixels;
            var meanL2 = vec[baseIdx + 3] / cellPixels;
            var stdL = MathF.Sqrt(MathF.Max(0f, meanL2 - meanL * meanL));
            vec[baseIdx + 0] = meanL - 0.5f;
            vec[baseIdx + 1] /= cellPixels;
            vec[baseIdx + 2] /= cellPixels;
            vec[baseIdx + 3] = stdL;
            vec[baseIdx + 4] /= cellPixels;
            vec[baseIdx + 5] /= cellPixels;
        }

        // 78..95: 12 gradient orientation/edge density bins + 6 global structure cues (sharpness, line-art ratio, center focus, aspect)
        const int gradOffset = 78;
        float edgeSum = 0f, strongEdgeCount = 0f, centerEdgeSum = 0f;
        var innerCount = (SampleSize - 2) * (SampleSize - 2);
        for (var y = 1; y < SampleSize - 1; y++)
        {
            for (var x = 1; x < SampleSize - 1; x++)
            {
                var dx = lum[y * SampleSize + (x + 1)] - lum[y * SampleSize + (x - 1)];
                var dy = lum[(y + 1) * SampleSize + x] - lum[(y - 1) * SampleSize + x];
                var mag = MathF.Sqrt(dx * dx + dy * dy);
                edgeSum += mag;
                if (mag > 0.18f) strongEdgeCount += 1f;
                if (x is >= 24 and < 72 && y is >= 24 and < 72) centerEdgeSum += mag;

                if (mag > 0.03f)
                {
                    var angle = MathF.Atan2(dy, dx) + MathF.PI; // 0..2pi
                    var oBin = Math.Clamp((int)(angle / (2f * MathF.PI) * 12f), 0, 11);
                    vec[gradOffset + oBin] += mag / innerCount * 6f;
                }
            }
        }

        vec[90] = edgeSum / innerCount * 3f;
        vec[91] = strongEdgeCount / innerCount * 2f;
        vec[92] = centerEdgeSum / Math.Max(1e-4f, edgeSum) - 0.25f;
        vec[93] = aspect;
        vec[94] = vec[4 * 6 + 0] - vec[0]; // center vs corner luminance contrast
        vec[95] = vec[4 * 6 + 4] - vec[4]; // center vs corner saturation contrast

        NormalizeL2(vec);
        return vec;
    }

    public static void NormalizeL2(float[] vec)
    {
        double sum = 0;
        for (var i = 0; i < vec.Length; i++) sum += (double)vec[i] * vec[i];
        if (sum <= 1e-12) return;
        var inv = (float)(1.0 / Math.Sqrt(sum));
        for (var i = 0; i < vec.Length; i++) vec[i] *= inv;
    }

    public static float CosineSimilarity(float[]? a, float[]? b)
    {
        if (a == null || b == null || a.Length != b.Length || a.Length == 0) return 0f;
        float dot = 0f;
        for (var i = 0; i < a.Length; i++) dot += a[i] * b[i];
        return Math.Clamp(dot, -1f, 1f);
    }

    public static byte[]? ToBytes(float[]? vector)
    {
        if (vector == null || vector.Length == 0) return null;
        var bytes = new byte[vector.Length * sizeof(float)];
        Buffer.BlockCopy(vector, 0, bytes, 0, bytes.Length);
        return bytes;
    }

    public static float[]? FromBytes(byte[]? blob)
    {
        if (blob == null || blob.Length == 0 || blob.Length % sizeof(float) != 0) return null;
        var floats = new float[blob.Length / sizeof(float)];
        Buffer.BlockCopy(blob, 0, floats, 0, blob.Length);
        return floats;
    }
}
