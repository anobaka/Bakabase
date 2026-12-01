using Bakabase.Abstractions.Models.Domain;
using Bakabase.Abstractions.Models.Domain.Constants;

namespace Bakabase.Modules.Search.Models.Db
{
    public record ResourceSearchFilterDbModel
    {
        public ResourceSearchOwner? Owner { get; set; }
        public PropertyPool? PropertyPool { get; set; }
        public int? PropertyId { get; set; }
        public SearchOperation? Operation { get; set; }

        /// <summary>
        /// Serialized
        /// </summary>
        public string? Value { get; set; }

        // /// <summary>
        // /// Redundancy 
        // /// </summary>
        // public StandardValueType? ValueType { get; set; }
        /// <summary>Display order among sibling filters and groups in a saved query.</summary>
        public int? Position { get; set; }
        public bool Disabled { get; set; }
    }
}