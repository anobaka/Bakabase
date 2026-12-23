using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Text;
using System.Threading.Tasks;
using Bakabase.Infrastructures.Components.Gui;
using Bakabase.Modules.Alias.Abstractions.Models.Domain;
using Bakabase.Modules.Alias.Abstractions.Services;
using Bakabase.Modules.Alias.Models.Input;
using Bootstrap.Components.Miscellaneous.ResponseBuilders;
using Bootstrap.Components.Office.Excel;
using Bootstrap.Extensions;
using Bootstrap.Models.Constants;
using Bootstrap.Models.ResponseModels;
using Microsoft.AspNetCore.Mvc;
using NPOI.SS.UserModel;
using Swashbuckle.AspNetCore.Annotations;

namespace Bakabase.Service.Controllers
{
    [Route("~/alias")]
    public class AliasController(IAliasService aliasService) : Controller
    {
        [SwaggerOperation(OperationId = "SearchAliasGroups")]
        [HttpGet]
        public async Task<SearchResponse<Alias>> SearchGroups(AliasSearchInputModel model)
        {
            return await aliasService.SearchGroups(model);
        }

        [SwaggerOperation(OperationId = "PatchAlias")]
        [HttpPut]
        public async Task<BaseResponse> Patch(string text, [FromBody] AliasPatchInputModel model)
        {
            return await aliasService.Patch(text, model);
        }

        [SwaggerOperation(OperationId = "AddAlias")]
        [HttpPost]
        public async Task<BaseResponse> Add([FromBody] AliasAddInputModel model)
        {
            return await aliasService.Add(model);
        }

        [HttpDelete]
        [SwaggerOperation(OperationId = "DeleteAlias")]
        public async Task<BaseResponse> Delete(string text)
        {
            return await aliasService.Delete(text);
        }

        [HttpDelete("groups")]
        [SwaggerOperation(OperationId = "DeleteAliasGroups")]
        public async Task<BaseResponse> DeleteGroups(string[] preferredTexts)
        {
            return await aliasService.DeleteGroups(preferredTexts);
        }

        [HttpPut("merge")]
        [SwaggerOperation(OperationId = "MergeAliasGroups")]
        public async Task<BaseResponse> MergeGroups(string[] preferredTexts)
        {
            return await aliasService.MergeGroups(preferredTexts);
        }

        [HttpGet("xlsx")]
        [SwaggerOperation(OperationId = "ExportAliases")]
        public async Task<IActionResult> Export()
        {
            var aliases = await aliasService.GetAll();
            var preferredCandidatesMap = aliases.GroupBy(x => x.Preferred ?? x.Text)
                .ToDictionary(d => d.Key, d => d.Where(a => a.Text != d.Key).ToList());

            var lines = new List<SimpleColumn[]>();
            foreach (var a in preferredCandidatesMap)
            {
                lines.Add(new[] {a.Key}.Concat(a.Value.Select(b => b.Text)).Distinct().Where(t => t.IsNotEmpty()).Select(b => new SimpleColumn(b)).ToArray());
            }
            var bytes = ExcelUtils.CreateExcel(new ExcelData(lines));

            var filename = $"alias-{DateTime.Now:yyyyMMddHHmmss}.xlsx";
            return File(bytes, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", filename);
        }

        [HttpPost("import")]
        [SwaggerOperation(OperationId = "ImportAliases")]
        public async Task<BaseResponse> Import(string path)
        {
            if (string.IsNullOrWhiteSpace(path) || !System.IO.File.Exists(path))
            {
                return BaseResponseBuilder.BuildBadRequest("File does not exist.");
            }

            IEnumerable<string[]> rawData;
            using (var stream = System.IO.File.OpenRead(path))
            {
                var ext = Path.GetExtension(path);
                if (ext.Equals(".xlsx", StringComparison.OrdinalIgnoreCase) ||
                    ext.Equals(".xls", StringComparison.OrdinalIgnoreCase))
                {
                    rawData = ReadExcelLines(stream);
                }
                else
                {
                    rawData = CsvUtils.ReadAllLines(stream);
                }
            }

            var data = rawData
                .Select(row => row.Select(cell => cell?.Trim() ?? string.Empty)
                    .Where(cell => cell.IsNotEmpty())
                    .Distinct()
                    .ToArray())
                .Where(row => row.Length > 0)
                .ToList();
            var uniques = new Dictionary<string, int>();
            var duplicates = new HashSet<string>();
            for (var i = 0; i < data.Count; i++)
            {
                foreach (var d in data[i])
                {
                    if (!uniques.TryAdd(d, i))
                    {
                        duplicates.Add(d);
                    }
                }
            }

            if (duplicates.Any())
            {
                return BaseResponseBuilder.BuildBadRequest(
                    $"Duplicate aliases are found: {string.Join(',', duplicates)}");
            }

            await aliasService.MergeGroups(data.ToArray());

            return BaseResponseBuilder.Ok;
        }

        private static List<string[]> ReadExcelLines(Stream stream)
        {
            var rows = new List<string[]>();
            using var workbook = WorkbookFactory.Create(stream);
            if (workbook.NumberOfSheets == 0)
            {
                return rows;
            }

            var sheet = workbook.GetSheetAt(0);
            var formatter = new DataFormatter();
            for (var r = sheet.FirstRowNum; r <= sheet.LastRowNum; r++)
            {
                var row = sheet.GetRow(r);
                if (row == null || row.LastCellNum <= 0)
                {
                    continue;
                }

                var cells = new List<string>();
                for (var c = 0; c < row.LastCellNum; c++)
                {
                    var cell = row.GetCell(c);
                    var value = cell == null ? string.Empty : formatter.FormatCellValue(cell)?.Trim() ?? string.Empty;
                    if (!string.IsNullOrEmpty(value))
                    {
                        cells.Add(value);
                    }
                }

                if (cells.Count > 0)
                {
                    rows.Add(cells.ToArray());
                }
            }

            return rows;
        }
    }
}