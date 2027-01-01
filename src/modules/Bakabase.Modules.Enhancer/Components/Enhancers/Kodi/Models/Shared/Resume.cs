using System.Xml.Serialization;

namespace Bakabase.Modules.Enhancer.Components.Enhancers.Kodi.Models.Shared;

public record Resume
{
    [XmlElement("position", IsNullable = true)]
    public string? Position { get; set; }

    [XmlElement("total", IsNullable = true)]
    public string? Total { get; set; }
}