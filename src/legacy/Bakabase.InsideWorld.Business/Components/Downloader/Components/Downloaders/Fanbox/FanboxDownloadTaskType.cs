namespace Bakabase.InsideWorld.Business.Components.Downloader.Components.Downloaders.Fanbox
{
    /// <summary>
    /// Fanbox download task types
    /// </summary>
    public enum FanboxDownloadTaskType
    {
        /// <summary>
        /// Download all posts from a specific creator
        /// </summary>
        Creator = 1,

        /// <summary>
        /// Download posts from following creators
        /// </summary>
        Following = 2,

        /// <summary>
        /// Download a single post
        /// </summary>
        SinglePost = 3
    }
}
