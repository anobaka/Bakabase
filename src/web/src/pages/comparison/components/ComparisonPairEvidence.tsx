import type {
  BakabaseModulesComparisonModelsViewComparisonResultPairViewModel as Pair,
  BakabaseModulesComparisonModelsViewComparisonRuleViewModel as Rule,
} from "@/sdk/Api";
import { useTranslation } from "react-i18next";
import { Chip, Divider } from "@/components/bakaui";
import BriefProperty from "@/components/Chips/Property/BriefProperty";

type RuleLabel = Pick<Rule, "id" | "propertyName" | "propertyPool">;

export default function ComparisonPairEvidence({
  pair,
  rules,
  getName,
}: {
  pair: Pair;
  rules: RuleLabel[];
  getName: (id: number) => string;
}) {
  const { t } = useTranslation();
  const ruleScores = pair.ruleScores || [];
  const validRules = ruleScores.filter((rs) => !rs.isSkipped && !rs.isVetoed);
  const totalWeight = validRules.reduce((sum, rs) => sum + rs.weight, 0);
  const weightedSum = validRules.reduce((sum, rs) => sum + rs.score * rs.weight, 0);

  // Build formula parts for display
  const formulaParts = validRules.map((rs) => `${(rs.score * 100).toFixed(0)}%×${rs.weight}`);

  return (
    <>
      {/* Resource names */}
      <div className="font-medium mb-2 text-foreground break-words">
        <span className="break-all">{getName(pair.resource1Id)}</span>
        <span className="text-default-400 mx-2 whitespace-nowrap">vs</span>
        <span className="break-all">{getName(pair.resource2Id)}</span>
      </div>

      {/* Final score */}
      <div className="text-lg font-bold text-primary mb-3">
        {t("comparison.networkGraph.pairScore", {
          score: pair.totalScore.toFixed(1),
        })}
      </div>

      <Divider className="my-2" />

      {/* Rule details */}
      {ruleScores.length > 0 && (
        <div className="text-xs space-y-2">
          <div className="font-medium text-foreground">
            {t("comparison.networkGraph.ruleDetails")}:
          </div>
          {ruleScores.map((rs, idx) => {
            const ruleInfo = rules.find((rule) => rule.id === rs.ruleId);

            return (
              <div
                key={idx}
                className={`p-2 rounded ${
                  rs.isSkipped
                    ? "bg-default-100 text-default-400"
                    : rs.isVetoed
                      ? "bg-danger-50 text-danger"
                      : "bg-default-50"
                }`}
              >
                <div className="flex items-center justify-between gap-2 mb-1 flex-wrap">
                  <div className="flex items-center gap-2">
                    <span className="font-medium">
                      {t("comparison.label.rule")} {rs.order + 1}
                    </span>
                    {ruleInfo?.propertyName && (
                      <BriefProperty
                        chipProps={{ size: "sm" }}
                        fields={["pool", "name"]}
                        property={{
                          name: ruleInfo.propertyName,
                          pool: ruleInfo.propertyPool,
                        }}
                        showPoolChip={false}
                      />
                    )}
                  </div>
                  {rs.isSkipped ? (
                    <Chip color="default" size="sm" variant="flat">
                      {t("comparison.networkGraph.skipped")}
                    </Chip>
                  ) : rs.isVetoed ? (
                    <Chip color="danger" size="sm" variant="flat">
                      {t("comparison.networkGraph.vetoed")}
                    </Chip>
                  ) : (
                    <span className="text-primary font-medium">
                      {(rs.score * 100).toFixed(0)}% × {rs.weight}
                    </span>
                  )}
                </div>
                {!rs.isSkipped &&
                  !rs.isVetoed &&
                  rs.value1 !== undefined &&
                  rs.value2 !== undefined && (
                    <div className="text-default-500 mt-1">
                      <span className="break-all">{rs.value1 || "(empty)"}</span>
                      <span className="mx-2 text-default-300">vs</span>
                      <span className="break-all">{rs.value2 || "(empty)"}</span>
                    </div>
                  )}
              </div>
            );
          })}
        </div>
      )}

      {/* Calculation formula */}
      {totalWeight > 0 && (
        <>
          <Divider className="my-2" />
          <div className="text-xs text-default-500 space-y-1">
            <div className="font-medium text-foreground">{t("comparison.scoring.title")}:</div>
            <div className="font-mono bg-default-100 p-2 rounded overflow-x-auto">
              ({formulaParts.join(" + ")}) / {totalWeight} ={" "}
              {((weightedSum / totalWeight) * 100).toFixed(1)}%
            </div>
          </div>
        </>
      )}
    </>
  );
}
