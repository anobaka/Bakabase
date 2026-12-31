using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace Bakabase.InsideWorld.Business.Migrations
{
    /// <inheritdoc />
    public partial class AddPlatformHoldingsAndScopeToggles : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<bool>(
                name: "IsEnabled",
                table: "ProviderSlots",
                type: "INTEGER",
                nullable: false,
                defaultValue: true);

            migrationBuilder.AddColumn<bool>(
                name: "IsUserCustom",
                table: "ProviderSlots",
                type: "INTEGER",
                nullable: false,
                defaultValue: false);

            migrationBuilder.CreateTable(
                name: "PlatformHoldings",
                columns: table => new
                {
                    Id = table.Column<int>(type: "INTEGER", nullable: false)
                        .Annotation("Sqlite:Autoincrement", true),
                    SourceSlotId = table.Column<int>(type: "INTEGER", nullable: false),
                    PluginId = table.Column<string>(type: "TEXT", maxLength: 128, nullable: true),
                    SourceKey = table.Column<string>(type: "TEXT", maxLength: 256, nullable: false),
                    Account = table.Column<string>(type: "TEXT", maxLength: 128, nullable: true),
                    Title = table.Column<string>(type: "TEXT", maxLength: 512, nullable: true),
                    Subtitle = table.Column<string>(type: "TEXT", maxLength: 512, nullable: true),
                    Category = table.Column<string>(type: "TEXT", maxLength: 128, nullable: true),
                    CoverUrl = table.Column<string>(type: "TEXT", maxLength: 2048, nullable: true),
                    IsLocalAvailable = table.Column<bool>(type: "INTEGER", nullable: false),
                    LocalPath = table.Column<string>(type: "TEXT", maxLength: 2048, nullable: true),
                    ResourceId = table.Column<int>(type: "INTEGER", nullable: true),
                    IsHidden = table.Column<bool>(type: "INTEGER", nullable: false),
                    AcquiredAtUtc = table.Column<DateTime>(type: "TEXT", nullable: true),
                    AttributesJson = table.Column<string>(type: "TEXT", nullable: true),
                    CreatedAt = table.Column<DateTime>(type: "TEXT", nullable: false),
                    UpdatedAt = table.Column<DateTime>(type: "TEXT", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_PlatformHoldings", x => x.Id);
                });

            migrationBuilder.CreateIndex(
                name: "IX_PlatformHoldings_ResourceId",
                table: "PlatformHoldings",
                column: "ResourceId");

            migrationBuilder.CreateIndex(
                name: "IX_PlatformHoldings_SourceSlotId_IsHidden",
                table: "PlatformHoldings",
                columns: new[] { "SourceSlotId", "IsHidden" });

            migrationBuilder.CreateIndex(
                name: "IX_PlatformHoldings_SourceSlotId_SourceKey",
                table: "PlatformHoldings",
                columns: new[] { "SourceSlotId", "SourceKey" },
                unique: true);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "PlatformHoldings");

            migrationBuilder.DropColumn(
                name: "IsEnabled",
                table: "ProviderSlots");

            migrationBuilder.DropColumn(
                name: "IsUserCustom",
                table: "ProviderSlots");
        }
    }
}
