using System.Xml.Serialization;

namespace Bakabase.Modules.Enhancer.Components.Enhancers.Kodi.Models.Shared;

public record Rating
{
    [XmlAttribute("name")]
    public string? Name { get; set; }

    [XmlAttribute("max")]
    public string? Max { get; set; }

    [XmlAttribute("default")]
    public string? Default { get; set; }

    [XmlElement("value", IsNullable = true)]
    public string? Value { get; set; }

    [XmlElement("votes", IsNullable = true)]
    public string? Votes { get; set; }
}