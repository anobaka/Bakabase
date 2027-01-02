using Bakabase.Modules.Enhancer.Components.Enhancers.Kodi.Models.Shared;

namespace Bakabase.Modules.Enhancer.Components.Enhancers.Kodi.Models;

using System.Collections.Generic;
using System.Xml.Serialization;

[XmlRoot("tvshow")]
public record TvShow
{
    [XmlElement("title", IsNullable = true)]
    public string? Title { get; set; }

    [XmlElement("originaltitle", IsNullable = true)]
    public string? OriginalTitle { get; set; }

    [XmlElement("sorttitle", IsNullable = true)]
    public string? SortTitle { get; set; }

    [XmlElement("showtitle", IsNullable = true)]
    public string? ShowTitle { get; set; }

    [XmlArray("ratings")]
    [XmlArrayItem("rating")]
    public List<Rating>? Ratings { get; set; }

    [XmlElement("userrating", IsNullable = true)]
    public string? UserRating { get; set; }

    [XmlElement("top250", IsNullable = true)]
    public string? Top250 { get; set; }

    [XmlElement("season", IsNullable = true)]
    public string? Season { get; set; }

    [XmlElement("episode", IsNullable = true)]
    public string? Episode { get; set; }

    [XmlElement("displayseason", IsNullable = true)]
    public string? DisplaySeason { get; set; }

    [XmlElement("displayepisode", IsNullable = true)]
    public string? DisplayEpisode { get; set; }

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

    [XmlElement("tag")]
    public List<string>? Tags { get; set; }

    [XmlElement("premiered", IsNullable = true)]
    public string? Premiered { get; set; }

    [XmlElement("year", IsNullable = true)]
    public string? Year { get; set; }

    [XmlElement("status", IsNullable = true)]
    public string? Status { get; set; }

    [XmlElement("code", IsNullable = true)]
    public string? Code { get; set; }

    [XmlElement("aired", IsNullable = true)]
    public string? Aired { get; set; }

    [XmlElement("studio", IsNullable = true)]
    public string? Studio { get; set; }

    [XmlElement("trailer", IsNullable = true)]
    public string? Trailer { get; set; }

    [XmlElement("actor")]
    public List<Actor>? Actors { get; set; }

    [XmlElement("namedseason")]
    public List<NamedSeason>? NamedSeasons { get; set; }

    [XmlElement("resume", IsNullable = true)]
    public Resume? Resume { get; set; }

    [XmlElement("dateadded", IsNullable = true)]
    public string? DateAdded { get; set; }
}