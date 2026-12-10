namespace Bakabase.Service.Models.Input;

public record ResourceDeleteFilesInputModel
{
    public string[] FilePaths { get; set; } = [];
}
