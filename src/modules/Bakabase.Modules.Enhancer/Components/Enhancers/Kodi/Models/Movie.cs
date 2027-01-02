using Bakabase.Modules.Enhancer.Components.Enhancers.Kodi.Models.Shared;
using System.Collections.Generic;
using System.Xml.Serialization;

namespace Bakabase.Modules.Enhancer.Components.Enhancers.Kodi.Models;

[XmlRoot("movie")]
public record Movie
{
    [XmlElement("title", IsNullable = true)]
    public string? Title { get; set; }

    [XmlElement("originaltitle", IsNullable = true)]
    public string? OriginalTitle { get; set; }

    [XmlElement("sorttitle", IsNullable = true)]
    public string? SortTitle { get; set; }

    [XmlArray("ratings")]
    [XmlArrayItem("rating")]
    public List<Rating>? Ratings { get; set; }

    [XmlElement("userrating", IsNullable = true)]
    public string? UserRating { get; set; }

    [XmlElement("top250", IsNullable = true)]
    public string? Top250 { get; set; }

    [XmlElement("outline", IsNullable = true)]
    public string? Outline { get; set; }

    [XmlElement("plot", IsNullable = true)]
    public string? Plot { get; set; }

    [XmlElement("tagline", IsNullable = true)]
    public string? Tagline { get; set; }

    [XmlElement("runtime", IsNullable = true)]
    public string? Runtime { get; set; }

    [XmlArray("thumbs")]
    [XmlArrayItem("thumb")]
    public List<Thumb>? Thumbs { get; set; }

    [XmlArray("fanart")]
    [XmlArrayItem("thumb")]
    public List<FanartThumb>? FanartThumbs { get; set; }

    [XmlElement("mpaa", IsNullable = true)]
    public string? Mpaa { get; set; }

    [XmlElement("playcount", IsNullable = true)]
    public string? PlayCount { get; set; }

    [XmlElement("lastplayed", IsNullable = true)]
    public string? LastPlayed { get; set; }

    [XmlElement("id", IsNullable = true)]
    public string? Id { get; set; }

    [XmlElement("uniqueid")]
    public List<UniqueId>? UniqueIds { get; set; }

    [XmlElement("genre")]
    public List<string>? Genres { get; set; }

    [XmlElement("country")]
    public List<string>? Countries { get; set; }

    [XmlElement("set", IsNullable = true)]
    public MovieSet? Set { get; set; }

    [XmlElement("tag")]
    public List<string>? Tags { get; set; }

    [XmlElement("videoassettitle", IsNullable = true)]
    public string? VideoAssetTitle { get; set; }

    [XmlElement("videoassetid", IsNullable = true)]
    public string? VideoAssetId { get; set; }

    [XmlElement("videoassettype", IsNullable = true)]
    public string? VideoAssetType { get; set; }

    [XmlElement("hasvideoversions", IsNullable = true)]
    public string? HasVideoVersions { get; set; }

    [XmlElement("hasvideoextras", IsNullable = true)]
    public string? HasVideoExtras { get; set; }

    [XmlElement("isdefaultvideoversion", IsNullable = true)]
    public string? IsDefaultVideoVersion { get; set; }

    [XmlElement("credits")]
    public List<string>? Credits { get; set; }

    [XmlElement("director")]
    public List<string>? Directors { get; set; }

    [XmlElement("premiered", IsNullable = true)]
    public string? Premiered { get; set; }

    [XmlElement("year", IsNullable = true)]
    public string? Year { get; set; }

    [XmlElement("status", IsNullable = true)]
    public string? Status { get; set; }

    [XmlElement("studio", IsNullable = true)]
    public string? Studio { get; set; }

    [XmlElement("trailer", IsNullable = true)]
    public string? Trailer { get; set; }

    [XmlElement("actor")]
    public List<Actor>? Actors { get; set; }
}