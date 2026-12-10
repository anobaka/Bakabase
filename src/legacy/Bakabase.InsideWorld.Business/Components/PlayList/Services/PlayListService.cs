using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using Bakabase.InsideWorld.Business.Components.PlayList.Extensions;
using Bakabase.InsideWorld.Business.Components.PlayList.Models.Db;
using Bakabase.InsideWorld.Business.Components.PlayList.Models.Domain;
using Bakabase.InsideWorld.Business.Components.PlayList.Models.Input;
using Bootstrap.Components.Miscellaneous.ResponseBuilders;
using Bootstrap.Components.Orm.Infrastructures;
using Bootstrap.Models.ResponseModels;
using Microsoft.EntityFrameworkCore;

namespace Bakabase.InsideWorld.Business.Components.PlayList.Services
{
    public class PlayListService : ResourceService<BakabaseDbContext, PlayListDbModel, int>, IPlayListService
    {
        public PlayListService(IServiceProvider serviceProvider) : base(serviceProvider)
        {
        }

        public async Task<BaseResponse> Patch(int id, PlayListPatchInputModel model)
        {
            var entity = await GetByKey(id);
            if (entity == null)
            {
                return BaseResponseBuilder.NotFound;
            }

            // Apply selective updates
            if (model.Name != null)
            {
                var name = model.Name.Trim();
                if (string.IsNullOrWhiteSpace(name))
                {
                    return BaseResponseBuilder.BuildBadRequest("Playlist name cannot be empty");
                }

                // Check for duplicate names
                if (await DbContext.Set<PlayListDbModel>()
                        .AnyAsync(x => x.Name == name && x.Id != id))
                {
                    return BaseResponseBuilder.BuildBadRequest($"Playlist with name '{name}' already exists");
                }

                entity.Name = name;
            }

            if (model.Items != null)
            {
                entity.ItemsJson = Newtonsoft.Json.JsonConvert.SerializeObject(model.Items);
            }

            if (model.Interval.HasValue)
            {
                entity.Interval = Math.Max(0, model.Interval.Value);
            }

            if (model.Order.HasValue)
            {
                entity.Order = model.Order.Value;
            }

            return await Update(entity);
        }

        public async Task<BaseResponse> Put(int id, Models.Domain.PlayList model)
        {
            var existingEntity = await GetByKey(id);
            if (existingEntity == null)
            {
                return BaseResponseBuilder.NotFound;
            }

            var name = model.Name?.Trim() ?? string.Empty;
            if (string.IsNullOrWhiteSpace(name))
            {
                return BaseResponseBuilder.BuildBadRequest("Playlist name cannot be empty");
            }

            // Check for duplicate names
            if (await DbContext.Set<PlayListDbModel>()
                    .AnyAsync(x => x.Name == name && x.Id != id))
            {
                return BaseResponseBuilder.BuildBadRequest($"Playlist with name '{name}' already exists");
            }

            // Update the tracked entity directly to avoid EF Core duplicate-key tracking conflicts
            existingEntity.Name = name;
            existingEntity.ItemsJson = Newtonsoft.Json.JsonConvert.SerializeObject(model.Items ?? new List<PlayListItem>());
            existingEntity.Interval = Math.Max(0, model.Interval);
            existingEntity.Order = model.Order;

            return await Update(existingEntity);
        }

        public async Task<BaseResponse> Delete(int id)
        {
            return await RemoveByKey(id);
        }

        public async Task<Models.Domain.PlayList?> Get(int id)
        {
            var entity = await GetByKey(id);
            return entity?.ToDomainModel();
        }

        public async Task<List<Models.Domain.PlayList>> GetAll()
        {
            var entities = await base.GetAll();
            return entities.Select(e => e.ToDomainModel()).OrderBy(d => d.Order).ThenBy(d => d.Id).ToList();
        }

        public async Task<BaseResponse> Add(PlayListAddInputModel model)
        {
            var name = model.Name?.Trim() ?? string.Empty;
            if (string.IsNullOrWhiteSpace(name))
            {
                return BaseResponseBuilder.BuildBadRequest("Playlist name cannot be empty");
            }

            if (await DbContext.Set<PlayListDbModel>()
                    .AnyAsync(x => x.Name == name))
            {
                return BaseResponseBuilder.BuildBadRequest($"Playlist with name '{name}' already exists");
            }

            var maxOrder = await DbContext.Set<PlayListDbModel>()
                .Select(x => (int?)x.Order)
                .MaxAsync();

            var domainModel = new Models.Domain.PlayList
            {
                Name = name,
                Items = new List<PlayListItem>(),
                Order = (maxOrder ?? -1) + 1
            };
            var dbModel = domainModel.ToDbModel();
            return await base.Add(dbModel);
        }
    }
}