import { describe, expect, it } from "vitest";

import {
  buildConfigJson,
  getPreviewConfigurationHint,
  hasValidPropertyValueExtractor,
  normalizeLegacyPropertyMarkConfig,
  parseMarkConfig,
} from "../utils";

import {
  PathMarkApplyScope,
  PathMarkType,
  PathMatchMode,
  PropertyValueType,
  PathMarkValueBasePath,
} from "@/sdk/constants";

const legacyPropertyConfig = {
  matchMode: PathMatchMode.Layer,
  pool: 4,
  propertyId: 52,
  valueType: PropertyValueType.Dynamic,
  valueLayer: -1,
  applyScope: PathMarkApplyScope.MatchedOnly,
};

describe("preview configuration guidance", () => {
  it("requires fixed library values and treats an explicit empty list as authoritative", () => {
    for (const mediaLibraryIds of [[], [0], [-1], [1.5]]) {
      const config = {
        ...parseMarkConfig(undefined, PathMarkType.MediaLibrary),
        mediaLibraryId: 9,
        mediaLibraryIds,
      };

      expect(getPreviewConfigurationHint(config, PathMarkType.MediaLibrary)).toBe(
        "pathMarkConfig.preview.configureMediaLibraries",
      );
    }
    expect(
      getPreviewConfigurationHint(
        {
          ...parseMarkConfig(undefined, PathMarkType.MediaLibrary),
          mediaLibraryIds: [1, 2],
        },
        PathMarkType.MediaLibrary,
      ),
    ).toBeUndefined();
  });
  it.each([false, 0, "False", "0"])("accepts an existing fixed scalar value %s", (fixedValue) => {
    const config = parseMarkConfig(
      JSON.stringify({ ...legacyPropertyConfig, valueType: PropertyValueType.Fixed, fixedValue }),
      PathMarkType.Property,
    );

    expect(getPreviewConfigurationHint(config, PathMarkType.Property)).toBeUndefined();
  });
});

describe("fixed media library values", () => {
  it("reads a legacy single library and saves the full multiple-library selection", () => {
    const config = parseMarkConfig(
      JSON.stringify({
        matchMode: PathMatchMode.Layer,
        layer: 0,
        valueType: PropertyValueType.Fixed,
        mediaLibraryId: 2,
      }),
      PathMarkType.MediaLibrary,
    );

    expect(config.mediaLibraryIds).toEqual([2]);
    const saved = JSON.parse(
      buildConfigJson({ ...config, mediaLibraryIds: [2, 3] }, PathMarkType.MediaLibrary),
    );

    expect(saved).toMatchObject({ mediaLibraryId: 2, mediaLibraryIds: [2, 3] });
    expect(
      parseMarkConfig(JSON.stringify(saved), PathMarkType.MediaLibrary).mediaLibraryIds,
    ).toEqual([2, 3]);
  });

  it("does not revive a removed legacy library or emit fixed values for dynamic marks", () => {
    const config = parseMarkConfig(
      JSON.stringify({
        mediaLibraryId: 2,
        mediaLibraryIds: [],
        valueType: PropertyValueType.Fixed,
      }),
      PathMarkType.MediaLibrary,
    );
    const fixed = JSON.parse(buildConfigJson(config, PathMarkType.MediaLibrary));

    expect(fixed.mediaLibraryIds).toEqual([]);
    expect(fixed).not.toHaveProperty("mediaLibraryId");
    const dynamic = JSON.parse(
      buildConfigJson(
        {
          ...config,
          mediaLibraryIds: [2, 3],
          mediaLibraryValueType: PropertyValueType.Dynamic,
        },
        PathMarkType.MediaLibrary,
      ),
    );

    expect(dynamic).not.toHaveProperty("mediaLibraryIds");
    expect(dynamic).not.toHaveProperty("mediaLibraryId");
  });
});

describe("legacy V220 property mark compatibility", () => {
  it("restores the original all-resources-under-path applicability", () => {
    const config = parseMarkConfig(JSON.stringify(legacyPropertyConfig), PathMarkType.Property);

    expect(config).toMatchObject({
      matchMode: PathMatchMode.Layer,
      layer: 0,
      applyScope: PathMarkApplyScope.MatchedAndSubdirectories,
      propertyPool: 4,
      propertyId: 52,
      valueType: PropertyValueType.Dynamic,
      valueLayer: -1,
    });
  });

  it("persists an explicit selector instead of layer zero plus matched-only", () => {
    const config = parseMarkConfig(JSON.stringify(legacyPropertyConfig), PathMarkType.Property);
    const configJson = buildConfigJson(config, PathMarkType.Property);

    expect(JSON.parse(configJson)).toMatchObject({
      matchMode: PathMatchMode.Layer,
      layer: 0,
      applyScope: PathMarkApplyScope.MatchedAndSubdirectories,
      pool: 4,
      propertyId: 52,
      valueLayer: -1,
    });
  });

  it("preserves a legacy regex value extractor while canonicalizing its selector", () => {
    const config = parseMarkConfig(
      JSON.stringify({
        ...legacyPropertyConfig,
        matchMode: PathMatchMode.Regex,
        valueLayer: undefined,
        valueRegex: "^([^/]+)$",
      }),
      PathMarkType.Property,
    );
    const savedConfig = JSON.parse(buildConfigJson(config, PathMarkType.Property));

    expect(config).toMatchObject({
      matchMode: PathMatchMode.Layer,
      layer: 0,
      applyScope: PathMarkApplyScope.MatchedAndSubdirectories,
      valueMatchMode: PathMatchMode.Regex,
      valueRegex: "^([^/]+)$",
    });
    expect(savedConfig).toMatchObject({
      matchMode: PathMatchMode.Layer,
      layer: 0,
      applyScope: PathMarkApplyScope.MatchedAndSubdirectories,
      valueRegex: "^([^/]+)$",
      valueRegexMatchesResourcePath: true,
    });
    expect(savedConfig).not.toHaveProperty("valueLayer");
  });

  it("treats an omitted V220 apply scope as its backend default", () => {
    const config = parseMarkConfig(
      JSON.stringify({
        ...legacyPropertyConfig,
        applyScope: undefined,
      }),
      PathMarkType.Property,
    );

    expect(config).toMatchObject({
      matchMode: PathMatchMode.Layer,
      layer: 0,
      applyScope: PathMarkApplyScope.MatchedAndSubdirectories,
      valueLayer: -1,
    });
  });

  it("does not expand an explicit modern property selector", () => {
    const config = parseMarkConfig(
      JSON.stringify({
        ...legacyPropertyConfig,
        layer: 0,
      }),
      PathMarkType.Property,
    );

    expect(config.layer).toBe(0);
    expect(config.applyScope).toBe(PathMarkApplyScope.MatchedOnly);
  });

  it("does not apply property compatibility to other mark types", () => {
    const config = normalizeLegacyPropertyMarkConfig(
      { ...legacyPropertyConfig },
      PathMarkType.MediaLibrary,
    );

    expect(config).toEqual(legacyPropertyConfig);
  });

  it("requires the V220 match mode and value extractor to agree", () => {
    const unknownMode = normalizeLegacyPropertyMarkConfig(
      { ...legacyPropertyConfig, matchMode: 0 as PathMatchMode },
      PathMarkType.Property,
    );
    const mismatchedLayer = normalizeLegacyPropertyMarkConfig(
      {
        ...legacyPropertyConfig,
        matchMode: PathMatchMode.Regex,
      },
      PathMarkType.Property,
    );
    const mismatchedRegex = normalizeLegacyPropertyMarkConfig(
      {
        ...legacyPropertyConfig,
        matchMode: PathMatchMode.Layer,
        valueLayer: undefined,
        valueRegex: "^(AV)$",
      },
      PathMarkType.Property,
    );

    expect(unknownMode).toEqual({ ...legacyPropertyConfig, matchMode: 0 });
    expect(mismatchedLayer).toEqual({
      ...legacyPropertyConfig,
      matchMode: PathMatchMode.Regex,
    });
    expect(mismatchedRegex).toEqual({
      ...legacyPropertyConfig,
      matchMode: PathMatchMode.Layer,
      valueLayer: undefined,
      valueRegex: "^(AV)$",
    });
  });

  it("does not repair malformed or fixed-value property configs while saving", () => {
    const rawFixedConfig = {
      ...legacyPropertyConfig,
      valueType: PropertyValueType.Fixed,
    };
    const rawMissingExtractorConfig = {
      ...legacyPropertyConfig,
      valueLayer: undefined,
    };
    const fixedConfig = JSON.parse(
      buildConfigJson(
        parseMarkConfig(JSON.stringify(rawFixedConfig), PathMarkType.Property),
        PathMarkType.Property,
      ),
    );
    const missingExtractorConfig = JSON.parse(
      buildConfigJson(
        parseMarkConfig(JSON.stringify(rawMissingExtractorConfig), PathMarkType.Property),
        PathMarkType.Property,
      ),
    );

    expect(fixedConfig).not.toHaveProperty("layer");
    expect(fixedConfig).not.toHaveProperty("regex");
    expect(missingExtractorConfig).not.toHaveProperty("layer");
    expect(missingExtractorConfig).not.toHaveProperty("regex");
    expect(missingExtractorConfig).not.toHaveProperty("valueLayer");
    expect(missingExtractorConfig).not.toHaveProperty("valueRegex");
  });

  it("keeps the existing defaults for a newly created property mark", () => {
    const config = parseMarkConfig(undefined, PathMarkType.Property);

    expect(config.layer).toBe(0);
    expect(config.valueLayer).toBe(0);
    expect(config.applyScope).toBe(PathMarkApplyScope.MatchedOnly);
  });

  it("keeps a cleared migrated regex in regex mode and rejects saving it", () => {
    const config = parseMarkConfig(
      JSON.stringify({
        ...legacyPropertyConfig,
        matchMode: PathMatchMode.Layer,
        layer: 0,
        valueLayer: undefined,
        valueRegex: "",
        valueRegexMatchesResourcePath: true,
        applyScope: PathMarkApplyScope.MatchedAndSubdirectories,
      }),
      PathMarkType.Property,
    );

    expect(config.valueMatchMode).toBe(PathMatchMode.Regex);
    expect(hasValidPropertyValueExtractor(config, PathMarkType.Property)).toBe(false);
  });

  it("requires an explicit extractor only for dynamic property marks", () => {
    const missingLayer = {
      ...parseMarkConfig(JSON.stringify({}), PathMarkType.Property),
      valueType: PropertyValueType.Dynamic,
      valueMatchMode: PathMatchMode.Layer,
      valueLayer: undefined,
    };

    expect(hasValidPropertyValueExtractor(missingLayer, PathMarkType.Property)).toBe(false);
    expect(
      hasValidPropertyValueExtractor({ ...missingLayer, valueLayer: 0 }, PathMarkType.Property),
    ).toBe(true);
    expect(
      hasValidPropertyValueExtractor(
        { ...missingLayer, valueLayer: Number.NaN },
        PathMarkType.Property,
      ),
    ).toBe(false);
    expect(
      hasValidPropertyValueExtractor(
        { ...missingLayer, valueMatchMode: PathMatchMode.Regex, valueRegex: "^(AV)$" },
        PathMarkType.Property,
      ),
    ).toBe(true);
    expect(hasValidPropertyValueExtractor(missingLayer, PathMarkType.MediaLibrary)).toBe(true);
  });
});

describe("explicit value anchors", () => {
  it.each([PathMarkType.Property, PathMarkType.MediaLibrary])(
    "defaults older configs to the mark path (type %s)",
    (markType) => {
      const config = parseMarkConfig(
        JSON.stringify({
          matchMode: PathMatchMode.Layer,
          layer: 1,
          valueType: PropertyValueType.Dynamic,
          valueLayer: 0,
        }),
        markType,
      );

      expect(config.valueBasePath).toBe(PathMarkValueBasePath.MarkPath);
      expect(JSON.parse(buildConfigJson(config, markType)).valueBasePath).toBe(
        PathMarkValueBasePath.MarkPath,
      );
    },
  );

  it("preserves the old media-library regex mode even when a default layer is stored", () => {
    const config = parseMarkConfig(
      JSON.stringify({
        matchMode: PathMatchMode.Regex,
        regex: ".*",
        valueType: PropertyValueType.Dynamic,
        layerToMediaLibrary: 0,
        regexToMediaLibrary: "(library)",
      }),
      PathMarkType.MediaLibrary,
    );

    expect(config.valueMatchMode).toBe(PathMatchMode.Regex);
    const saved = JSON.parse(buildConfigJson(config, PathMarkType.MediaLibrary));

    expect(saved).toMatchObject({
      valueMatchMode: PathMatchMode.Regex,
      regexToMediaLibrary: "(library)",
    });
    expect(saved).not.toHaveProperty("layerToMediaLibrary");
  });

  it.each([PathMarkType.Property, PathMarkType.MediaLibrary])(
    "keeps matching independent of the anchor and extraction mode (type %s)",
    (markType) => {
      const config = parseMarkConfig(undefined, markType);
      const matching = {
        matchMode: PathMatchMode.Layer,
        layer: 1,
        applyScope: PathMarkApplyScope.MatchedAndSubdirectories,
      };
      const saved = JSON.parse(
        buildConfigJson(
          {
            ...config,
            ...matching,
            valueType: PropertyValueType.Dynamic,
            mediaLibraryValueType: PropertyValueType.Dynamic,
            valueBasePath: PathMarkValueBasePath.ResourcePath,
            valueMatchMode: PathMatchMode.Regex,
            valueRegex: "(name)",
            regexToMediaLibrary: "(name)",
            valueLayer: 1,
            layerToMediaLibrary: 1,
          },
          markType,
        ),
      );

      expect(saved).toMatchObject({
        ...matching,
        valueBasePath: PathMarkValueBasePath.ResourcePath,
        valueMatchMode: PathMatchMode.Regex,
      });
      expect(saved).not.toHaveProperty("valueLayer");
      expect(saved).not.toHaveProperty("layerToMediaLibrary");
    },
  );

  it.each([PathMarkType.Property, PathMarkType.MediaLibrary])(
    "rejects positive resource layers without rejecting regex with an inactive layer (type %s)",
    (markType) => {
      const config = {
        ...parseMarkConfig(undefined, markType),
        valueType: PropertyValueType.Dynamic,
        mediaLibraryValueType: PropertyValueType.Dynamic,
        valueBasePath: PathMarkValueBasePath.ResourcePath,
        valueMatchMode: PathMatchMode.Layer,
        valueLayer: 1,
        layerToMediaLibrary: 1,
      };

      expect(hasValidPropertyValueExtractor(config, markType)).toBe(false);
      expect(
        hasValidPropertyValueExtractor(
          { ...config, valueLayer: -1, layerToMediaLibrary: -1 },
          markType,
        ),
      ).toBe(true);
      expect(
        hasValidPropertyValueExtractor(
          {
            ...config,
            valueMatchMode: PathMatchMode.Regex,
            valueRegex: "(name)",
            regexToMediaLibrary: "(name)",
          },
          markType,
        ),
      ).toBe(true);
    },
  );

  it("does not reinterpret an explicit modern selectorless config as migrated wildcard applicability", () => {
    for (const explicit of [
      { valueBasePath: PathMarkValueBasePath.ResourcePath },
      { valueMatchMode: PathMatchMode.Layer },
    ]) {
      const raw = { ...legacyPropertyConfig, ...explicit };

      expect(normalizeLegacyPropertyMarkConfig(raw, PathMarkType.Property)).toEqual(raw);
    }
  });
});

describe("opening transferred marks", () => {
  it.each([PathMarkType.Resource, PathMarkType.Property, PathMarkType.MediaLibrary])(
    "preserves a PascalCase regex in type %s",
    (markType) => {
      const config = parseMarkConfig(
        JSON.stringify({
          MatchMode: PathMatchMode.Regex,
          Layer: 0,
          Regex: "^Chapter-[0-9]+$",
          FsTypeFilter: 2,
          ApplyScope: PathMarkApplyScope.MatchedAndSubdirectories,
          Pool: 4,
          PropertyId: 52,
          ValueType: PropertyValueType.Fixed,
          FixedValue: '{"KeepCase":true}',
          MediaLibraryIds: [10, 20],
        }),
        markType,
      );
      const saved = JSON.parse(buildConfigJson(config, markType));

      expect(saved).toMatchObject({
        matchMode: PathMatchMode.Regex,
        regex: "^Chapter-[0-9]+$",
        applyScope: PathMarkApplyScope.MatchedAndSubdirectories,
      });
      expect(saved).not.toHaveProperty("layer");
      if (markType === PathMarkType.Resource) expect(saved.fsTypeFilter).toBe(2);
      if (markType === PathMarkType.Property)
        expect(saved).toMatchObject({ pool: 4, propertyId: 52, fixedValue: '{"KeepCase":true}' });
      if (markType === PathMarkType.MediaLibrary) expect(saved.mediaLibraryIds).toEqual([10, 20]);
    },
  );

  it("does not treat a broken stored definition as an editable default", () => {
    expect(parseMarkConfig("{bad", PathMarkType.Resource).unreadable).toBe(true);
    expect(parseMarkConfig(undefined, PathMarkType.Resource).unreadable).toBeFalsy();
  });
});
