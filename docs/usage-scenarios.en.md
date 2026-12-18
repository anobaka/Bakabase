# Choose where to run Bakabase

[Choose a setup](https://www.bakabase.com/en/guide/deployment/) · [First launch](https://www.bakabase.com/en/guide/setup/) · [Connect to NAS media](https://www.bakabase.com/en/guide/nas-playback/)

If you usually organize and play media on one computer, start with the desktop app. This works even when all the files live on a NAS. To keep the library available while your computer is off, run Bakabase on an always-on device.

Once you have chosen a device, try the [collection management guide](https://www.bakabase.com/en/best-practices/). Start with two movies, [compare seasons and episodes as library entries](https://www.bakabase.com/en/best-practices/seasons/), or [combine folders from multiple drives](https://www.bakabase.com/en/best-practices/drives/).

## Organize and play on one computer

To lock this instance, open **Configuration → General → Access protection** and select **Set password**. The password applies to the desktop window and browsers. Sessions last up to 12 hours and can be locked from the same settings. Use HTTPS when accessing the instance over the internet.

If you forget the password, stop the instance, move `instance-access/password.hash` out of its application data directory, then restart and set a new password. Restarting ends existing password sessions.

Install and open the all-in-one desktop app. It starts its own library service. On first launch in 2.4, choose where to save the application data and start an empty library. [Desktop installation and updates](../README-en.md#installation-and-updates)

Go to **Media Library → Overview → Add local resources**. Choose the folder you want to index, for example `D:\Movies`, and select **Save and sync** after reviewing the matches. If the files are on a NAS, connect to the share from this computer first and choose a folder you can open, such as `\\nas\Media\Movies`.

Open a resource card and play the file on this computer. To choose an external player by file type, open **Resource Profile → Playback and opening → Players** for the matching profile and set a player installed here. The library and player use the same file paths, so this setup needs neither Docker nor management pairing.

## Run the library directly on the NAS

Choose this if the NAS supports Docker and you want it to serve the library independently of your PC. Give Bakabase a writable `/data` directory for its database and settings. Find the NAS’s local directory behind the media share, such as `/volume1/Media`, and mount it in the container at `/media`. When creating the movie library in the Docker web interface, choose `/media/Movies`. [Docker installation guide](docker-installation.en.md)

## Run Docker on a separate server

Choose this if your NAS provides storage and another machine runs Bakabase. On the Docker host, mount the NAS share over SMB or NFS. Open a known movie through that mount, for example under `/mnt/nas/media` on Linux or `/Volumes/Media` on a Mac. Use that host directory as the Docker bind source, mount it at `/media` and choose `/media/Movies` for the movie library. [Docker installation guide](docker-installation.en.md)

## Playing from either Docker setup

Open the Docker web interface to browse or use the built-in web player. For a desktop player that can load a sidecar subtitle or open the original comic archive, pair the playback computer’s Bakabase desktop app with the Docker server. On that computer, map `/media` to its own path to the same share, such as `\\nas\Media` on Windows. In **Playback settings**, put **Remote file · Custom player with a mapped path** first, then play a resource from the Docker library. [NAS mounts, pairing, playback and troubleshooting](docker-nas-playback.en.md)
