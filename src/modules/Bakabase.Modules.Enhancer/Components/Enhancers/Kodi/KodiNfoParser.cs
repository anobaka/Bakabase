using System.Text.RegularExpressions;
using System.Xml;
using System.Xml.Linq;
using System.Xml.Serialization;
using Bakabase.Modules.Enhancer.Components.Enhancers.Kodi.Models;

namespace Bakabase.Modules.Enhancer.Components.Enhancers.Kodi;

/// <summary>
/// Reads an NFO in Kodi's format, which Jellyfin, Emby and most scrapers write too.
/// </summary>
internal static partial class KodiNfoParser
{
    /// <summary>
    /// XML allows one declaration, at the very start. Files in the wild put a blank line before it, or repeat it
    /// for each episode.
    /// </summary>
    [GeneratedRegex(@"<\?xml\s[^>]*\?>")]
    private static partial System.Text.RegularExpressions.Regex XmlDeclaration();

    /// <returns>Null when there is no Kodi item in the text.</returns>
    /// <exception cref="XmlException">The text is not XML, such as a release group's plain-text .nfo.</exception>
    public static KodiEnhancerContext? Parse(string text)
    {
        var context = new KodiEnhancerContext();
        var found = false;

        using var reader = XmlReader.Create(new StringReader(XmlDeclaration().Replace(text, string.Empty)),
            // A file with several episodes holds one root element for each.
            new XmlReaderSettings { ConformanceLevel = ConformanceLevel.Fragment });
        try
        {
            while (!reader.EOF)
            {
                if (reader.NodeType == XmlNodeType.Element)
                {
                    // Leaves the reader behind the element.
                    found |= TryAdd(context, (XElement)XNode.ReadFrom(reader));
                }
                else
                {
                    reader.Read();
                }
            }
        }
        catch (XmlException) when (found)
        {
            // Kodi lets a link to the item's page follow it, and a link is not always valid XML.
        }

        return found ? context : null;
    }

    private static bool TryAdd(KodiEnhancerContext context, XElement element)
    {
        switch (element.Name.LocalName)
        {
            case "movie":
                context.Movie ??= Deserialize<Movie>(element);
                return true;
            case "tvshow":
                context.TvShow ??= Deserialize<TvShow>(element);
                return true;
            case "episodedetails":
                (context.Episodes ??= []).Add(Deserialize<EpisodeDetails>(element));
                return true;
            case "musicvideo":
                context.MusicVideo ??= Deserialize<MusicVideo>(element);
                return true;
            case "album":
                context.Album ??= Deserialize<Album>(element);
                return true;
            case "artist":
                context.Artist ??= Deserialize<Artist>(element);
                return true;
            default:
                return false;
        }
    }

    private static T Deserialize<T>(XElement element)
    {
        using var reader = element.CreateReader();
        return (T)new XmlSerializer(typeof(T)).Deserialize(reader)!;
    }
}
