# Run Bakabase with Docker

The 2.4 beta includes the server and browser interface in one Linux image for AMD64 and ARM64. Use Docker with the Compose plugin, Git, Bash and Python 3. On Windows, run the commands from WSL. [中文指南](docker-installation.md)

To play films with sidecar subtitles or open comic archives on another computer, see [NAS mounts, local playback and troubleshooting](docker-nas-playback.en.md).

## Configure the image and storage

For a fresh installation, clone the repository and copy the environment template. Run subsequent commands from the repository root.

```sh
git clone https://github.com/anobaka/Bakabase.git
cd Bakabase
cp docker/.env.example docker/.env
```

Edit `docker/.env`. Set an explicit published image tag and an existing, writable host directory for the database, settings and covers. The following uses one published beta as an example. For other versions, check the tag and supported architectures on [Docker Hub](https://hub.docker.com/r/anobaka/bakabase/tags).

```dotenv
BAKABASE_IMAGE=anobaka/bakabase:2.4.0-beta.896
BAKABASE_DATA_DIR=/srv/bakabase/data
```

Replace `/srv/bakabase/data` with your chosen directory. Compose mounts it at `/data`. To use existing media or save downloads, create `docker/compose.local.yaml` with the folders you need. Each `source` must be an existing absolute path on the Docker host. If Docker runs directly on the NAS, use its local media folder, for example `/volume1/Media`. If Docker runs on a separate server, mount the NAS share there over SMB or NFS and use that mount point, for example `/mnt/nas/media` on Linux or `/Volumes/Media` on macOS.

```yaml
services:
  server:
    volumes:
      - type: bind
        source: /srv/media
        target: /media
        bind:
          create_host_path: false
      - type: bind
        source: /srv/downloads
        target: /downloads
        bind:
          create_host_path: false
```

Inside Bakabase, use `/media` for the library and `/downloads` for downloads. To import an existing installation, stop it, copy its application data, and mount the copy read-only at `/import`. Mount its media files separately. [Mount examples](../docker/compose.local.example.yaml)

## Start the server

```sh
./docker/image.sh pull
./docker/image.sh up -d --no-build
./docker/image.sh logs -f server
```

Open the complete link after `Server setup:` in the logs, including its token. Choose an empty library or import from `/import`. After Setup finishes, open `http://localhost:34567` on the Docker host.

The default bind address is loopback. For a headless NAS with SSH, run `ssh -L 34567:127.0.0.1:34567 user@nas` on your computer, substituting your SSH login and host. Keep the tunnel open while you use the setup link.

For direct LAN access, set `BAKABASE_BIND_ADDRESS` to the host's LAN address in `docker/.env`. By default, any device that can reach the published port can manage the library. To authorize devices individually, require pairing under **Configuration → Remote access** before opening the port. Recreate the container after changing the address, port or mounts.

```sh
./docker/image.sh up -d --no-build --force-recreate
```

## Update or roll back

1. Stop the service with `./docker/image.sh stop server`. Back up the **entire host application data directory** to a separate location while the service is stopped.
2. Change `BAKABASE_IMAGE` in `docker/.env` to the target published tag. Keep the same data directory and media mounts.
3. Pull the image and recreate the container, then check the displayed version and open a resource from each library.

```sh
./docker/image.sh pull
./docker/image.sh up -d --no-build --force-recreate
```

To roll back, stop the service, restore the complete backup made for the older version, set its image tag and run the same two commands. Database upgrades can make newer data unreadable by older images. Keep any named data volumes when replacing a container.

## Build from source

In the same checkout, set `BAKABASE_IMAGE=bakabase:local` in `docker/.env`, keep your mounts and back up the data as for an update. Initialize the submodules and start the build.

```sh
git submodule update --init --recursive
./docker/source.sh
```

The helper builds and starts the `server` service in the same `bakabase` Compose project. To switch back, set a published image tag and follow the update steps above.
