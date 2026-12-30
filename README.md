# meterpane

`meterpane` is a small live dashboard for one machine. It shows CPU, memory
and disk use in a web page that updates every couple of seconds. It is a
single Node.js command with no dependencies.

A web page can't read a machine's CPU, memory or disk use by itself, so
meterpane runs a tiny server on the machine that reads them and streams them
to the page.

## Features

- CPU use overall and for each core, with a graph of the last 5 minutes.
- Memory use, with its own 5-minute graph, and swap use on Linux.
- Use and free space for each disk. On Linux every mounted disk is listed;
  on macOS and Windows the main disk is, and `--disk` picks others.
- Host name, operating system, uptime and load average.
- Live updates with
  [Server-Sent Events](https://developer.mozilla.org/en-US/docs/Web/API/Server-sent_events),
  and the page reconnects by itself if the server restarts.
- The same data as JSON at `/api/stats`, for scripts.
- Light and dark themes that follow your system setting.
- Listens only on this machine (`127.0.0.1`) unless you ask for more.
- No dependencies, no build step and no outside requests: the page is plain
  HTML, CSS and JavaScript served by Node's own `http` module.

## Install and run

You need [Node.js](https://nodejs.org/) 20 or newer. meterpane runs on
Linux, macOS and Windows.

```sh
git clone https://github.com/dariemjnr/meterpane.git
cd meterpane
node bin/meterpane.js
```

Then open <http://127.0.0.1:7650/> in a browser.

To have a `meterpane` command anywhere, install it from the clone:

```sh
npm install --global .
meterpane
```

## Usage

```
meterpane [OPTION]...
```

| Option | What it does |
| --- | --- |
| `-p`, `--port=PORT` | Port to listen on (default 7650; `0` picks a free one) |
| `-H`, `--host=HOST` | Address to listen on (default `127.0.0.1`) |
| `-i`, `--interval=SECONDS` | How often to read the stats (default 2, from 0.5 to 60) |
| `-d`, `--disk=PATH` | Show the disk that holds PATH; may be repeated |
| `-h`, `--help` | Show help |
| `-V`, `--version` | Show the version |

### Examples

Read the stats every second:

```sh
meterpane --interval 1
```

Show only the disks that hold your home folder and a backup drive:

```sh
meterpane --disk ~ --disk /mnt/backup
```

Get the numbers from a script:

```sh
curl -s http://127.0.0.1:7650/api/stats | jq '.cpu.percent, .memory.percent'
```

### Watching another machine

By default meterpane only answers requests from the machine it runs on. To
watch a server from your laptop, the safest way is an SSH tunnel, which
needs no change on the server:

```sh
ssh -L 7650:127.0.0.1:7650 my-server meterpane
```

and then open <http://127.0.0.1:7650/> on your laptop.

`--host 0.0.0.0` makes meterpane listen on every network address instead.
meterpane has no login yet, so anyone who can reach that port can see the
stats; only do this on a network you trust.

## API

| Path | What it returns |
| --- | --- |
| `GET /api/stats` | The latest reading as JSON |
| `GET /api/history` | CPU and memory percentages for the last 5 minutes |
| `GET /api/events` | A Server-Sent Events stream with a `snapshot` event per reading |
| `GET /metrics` | The latest reading in the Prometheus text exposition format (`text/plain; version=0.0.4`) |

To scrape meterpane from Prometheus:

```yaml
scrape_configs:
  - job_name: meterpane
    static_configs:
      - targets: ['127.0.0.1:7650']
```

A reading from `/api/stats` looks like this (shortened):

```json
{
  "time": 1797329209147,
  "host": { "hostname": "vm", "platform": "linux", "uptime": 304, "loadavg": [0, 0.01, 0] },
  "cpu": { "model": "Intel(R) Xeon(R) Processor @ 2.30GHz", "count": 4, "percent": 0.1, "cores": [0, 0, 0.5, 0] },
  "memory": { "total": 16868556800, "used": 367689728, "available": 16500867072, "percent": 2.2, "swap": null },
  "disks": [{ "path": "/", "total": 270553174016, "used": 8243195904, "free": 64108240896, "percent": 11.4 }]
}
```

Sizes are in bytes, times in milliseconds since 1970 and percentages from 0
to 100.

## How the numbers are worked out

- **CPU** is the share of time the processors were busy since the previous
  reading.
- **Memory** "used" is total memory minus what the system says is available.
  On Linux that is `MemAvailable` from `/proc/meminfo`, which counts caches
  the system can free as available. On macOS and Windows meterpane uses what
  Node reports as free memory, which leaves out caches, so the number can look
  higher than in Activity Monitor or Task Manager.
- **Disk** use is worked out like `df`: space reserved for the system is left
  out of the percentage, so a disk shows 100% when you can't write to it.

## Limitations

These are known gaps in version 0.1, and good places to start contributing:

- No login, so listening beyond this machine is only safe on a trusted
  network.
- Only CPU, memory and disk. Network traffic, disk activity, temperatures and
  processes aren't shown yet.
- History lives in memory and covers 5 minutes; it starts over when
  meterpane restarts.
- One machine per page; there is no view of several machines together.
- Not on npm yet, so install it from a clone.

## Contributing

Bug reports, ideas and pull requests are welcome. See
[CONTRIBUTING.md](CONTRIBUTING.md) for how to run, test and send changes.
Everyone taking part is expected to follow the
[Code of Conduct](CODE_OF_CONDUCT.md).

## License

meterpane is released under the [MIT License](LICENSE).
