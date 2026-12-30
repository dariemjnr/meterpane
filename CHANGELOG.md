# Changelog

All notable changes to meterpane are listed here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and version numbers
follow [Semantic Versioning](https://semver.org/).

## [Unreleased]

### Added

- `GET /metrics` endpoint exposing CPU, memory, swap, disk, load average, and
  uptime gauges in Prometheus text exposition format (`text/plain; version=0.0.4`).

## [0.1.0] - 2026-12-15

### Added

- Live web page with CPU use overall and per core, memory and swap use, and
  use and free space for each disk.
- Graphs of CPU and memory use over the last 5 minutes.
- Host name, operating system, uptime and load average.
- `/api/stats`, `/api/history` and `/api/events` (Server-Sent Events).
- `--port`, `--host`, `--interval` and `--disk` options.
- Listens on `127.0.0.1` by default, refuses requests for other host names
  when it does, and warns when listening on other addresses.
- Strict Content Security Policy; no dependencies and no outside requests.
- Light and dark themes.
- Unit, server and command-line tests, and GitHub Actions CI on Linux, macOS
  and Windows.
