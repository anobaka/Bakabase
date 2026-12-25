using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Bakabase.InsideWorld.Business.Migrations
{
    /// <inheritdoc />
    public partial class AddPreferenceTables : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "PreferenceFeedbacks",
                columns: table => new
                {
                    Id = table.Column<int>(type: "INTEGER", nullable: false)
                        .Annotation("Sqlite:Autoincrement", true),
                    ProfileId = table.Column<int>(type: "INTEGER", nullable: true),
                    ResourceId = table.Column<int>(type: "INTEGER", nullable: true),
                    ExternalTargetKey = table.Column<string>(type: "TEXT", nullable: true),
                    TargetTitle = table.Column<string>(type: "TEXT", nullable: true),
                    Verdict = table.Column<int>(type: "INTEGER", nullable: false),
                    IgnoreCoverStyle = table.Column<bool>(type: "INTEGER", nullable: false),
                    Revoked = table.Column<bool>(type: "INTEGER", nullable: false),
                    SnapshotFeaturesJson = table.Column<string>(type: "TEXT", nullable: true),
                    CreatedAt = table.Column<DateTime>(type: "TEXT", nullable: false),
                    RevokedAt = table.Column<DateTime>(type: "TEXT", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_PreferenceFeedbacks", x => x.Id);
                });

            migrationBuilder.CreateTable(
                name: "PreferenceProfiles",
                columns: table => new
                {
                    Id = table.Column<int>(type: "INTEGER", nullable: false)
                        .Annotation("Sqlite:Autoincrement", true),
                    Name = table.Column<string>(type: "TEXT", nullable: false),
                    Enabled = table.Column<bool>(type: "INTEGER", nullable: false),
                    Priority = table.Column<int>(type: "INTEGER", nullable: false),
                    MembershipFilterJson = table.Column<string>(type: "TEXT", nullable: true),
                    IgnoredPropertiesJson = table.Column<string>(type: "TEXT", nullable: true),
                    EnableInnerPageSampling = table.Column<bool>(type: "INTEGER", nullable: false),
                    AnchorsJson = table.Column<string>(type: "TEXT", nullable: true),
                    ThresholdsJson = table.Column<string>(type: "TEXT", nullable: true),
                    ModelSnapshotJson = table.Column<string>(type: "TEXT", nullable: true),
                    CreatedAt = table.Column<DateTime>(type: "TEXT", nullable: false),
                    UpdatedAt = table.Column<DateTime>(type: "TEXT", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_PreferenceProfiles", x => x.Id);
                });

            migrationBuilder.CreateTable(
                name: "ResourcePreferenceFeatureCaches",
                columns: table => new
                {
                    ResourceId = table.Column<int>(type: "INTEGER", nullable: false)
                        .Annotation("Sqlite:Autoincrement", true),
                    ContentSignature = table.Column<string>(type: "TEXT", nullable: false),
                    CoverVectorBlob = table.Column<byte[]>(type: "BLOB", nullable: true),
                    InnerVectorBlob = table.Column<byte[]>(type: "BLOB", nullable: true),
                    ExtractedTokensJson = table.Column<string>(type: "TEXT", nullable: true),
                    ExtractedAt = table.Column<DateTime>(type: "TEXT", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_ResourcePreferenceFeatureCaches", x => x.ResourceId);
                });

            migrationBuilder.CreateTable(
                name: "ResourcePreferenceScores",
                columns: table => new
                {
                    ResourceId = table.Column<int>(type: "INTEGER", nullable: false),
                    ProfileId = table.Column<int>(type: "INTEGER", nullable: false),
                    Score = table.Column<decimal>(type: "TEXT", nullable: false),
                    Tier = table.Column<int>(type: "INTEGER", nullable: false),
                    InnerDivergence = table.Column<bool>(type: "INTEGER", nullable: false),
                    ReasonsJson = table.Column<string>(type: "TEXT", nullable: true),
                    ModelVersion = table.Column<string>(type: "TEXT", nullable: false),
                    EvaluatedAt = table.Column<DateTime>(type: "TEXT", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_ResourcePreferenceScores", x => new { x.ResourceId, x.ProfileId });
                });

            migrationBuilder.CreateIndex(
                name: "IX_PreferenceFeedbacks_CreatedAt",
                table: "PreferenceFeedbacks",
                column: "CreatedAt");

            migrationBuilder.CreateIndex(
                name: "IX_PreferenceFeedbacks_ExternalTargetKey",
                table: "PreferenceFeedbacks",
                column: "ExternalTargetKey");

            migrationBuilder.CreateIndex(
                name: "IX_PreferenceFeedbacks_ResourceId",
                table: "PreferenceFeedbacks",
                column: "ResourceId");

            migrationBuilder.CreateIndex(
                name: "IX_ResourcePreferenceScores_ProfileId",
                table: "ResourcePreferenceScores",
                column: "ProfileId");

            migrationBuilder.CreateIndex(
                name: "IX_ResourcePreferenceScores_ResourceId",
                table: "ResourcePreferenceScores",
                column: "ResourceId");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "PreferenceFeedbacks");

            migrationBuilder.DropTable(
                name: "PreferenceProfiles");

            migrationBuilder.DropTable(
                name: "ResourcePreferenceFeatureCaches");

            migrationBuilder.DropTable(
                name: "ResourcePreferenceScores");
        }
    }
}
