using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Bakabase.InsideWorld.Business.Migrations
{
    /// <inheritdoc />
    public partial class AddComparisonPreferenceScoring : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<double>(
                name: "PreferenceScore",
                table: "ComparisonResultGroupMembers",
                type: "REAL",
                nullable: true);

            migrationBuilder.AddColumn<long>(
                name: "SizeBytes",
                table: "ComparisonResultGroupMembers",
                type: "INTEGER",
                nullable: true);

            migrationBuilder.AddColumn<string>(
                name: "PreferenceWeightsJson",
                table: "ComparisonPlans",
                type: "TEXT",
                nullable: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "PreferenceScore",
                table: "ComparisonResultGroupMembers");

            migrationBuilder.DropColumn(
                name: "SizeBytes",
                table: "ComparisonResultGroupMembers");

            migrationBuilder.DropColumn(
                name: "PreferenceWeightsJson",
                table: "ComparisonPlans");
        }
    }
}
