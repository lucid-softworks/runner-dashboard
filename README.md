# Runner dashboard

One read-only dashboard for disposable GitHub Actions runners on Apple Silicon (Tart) and Intel (VMware Fusion). Each machine has a health panel and two slots. The queue, job history, timings and cache statistics span all machines.

All workflows in `lucid-softworks/lumen` and `lucid-softworks/browser` are eligible, including reusable workflows called by releases. A single runner pool must advertise every requested label. The collector ignores GitHub-hosted jobs and lists unmatched queued `lucid-*` requests separately under **Unsupported runner labels**, with a link to the job. These entries never create runner demand.

The collector prioritizes the two oldest queued runs and two running workflows per repository. It rotates through other active runs in batches of up to eight total and saves progress with the jobs. GitHub decides which job a registered runner receives. Partial scans report how many runs still need inspection. A feed older than two minutes shows its last known count separately so other repositories can keep reporting live jobs.

Awaiting approval lists workflow runs blocked on the current head of an open PR. The collector checks up to 100 recent approval requests and 300 open PRs per repository every five minutes. The dashboard flags incomplete or stale readings. The collector never grants approval. They do not count as queued jobs.

The header shows the most recent GitHub App REST API quota shared by the hosts. The collector reads usage, remaining requests and the reset time from existing response headers. Snapshots older than two minutes are marked stale. For custom collectors, include an optional `quota` object on each repository snapshot with integer `used`, `remaining`, `limit`, `ts` and `reset` fields. Times are Unix milliseconds. Set `backoff` to the time collection will resume when paused.
The Lumen JIT cache panel shows the newest available main archive for each active macOS architecture. Its 24-hour restore rate counts completed JIT jobs with a known hit or miss. Intel disappears when it has no readings in that window. The collector samples up to 100 main caches every five minutes while quota allows. It shares only archive sizes and timestamps with the dashboard and marks readings stale after ten minutes.


## Run centrally

Use Node.js 24 and an OpenSSH client on the monitoring machine. The React UI in `src/` uses StyleX and Vite. Install build dependencies with npm on this machine only.

```sh
cp .env.example .env
# Edit .env to use your SSH config aliases and host names.
npm ci
npm test
node --env-file=.env dashboard.mjs
```

Open http://127.0.0.1:18741/ on the monitoring machine. The server also accepts the /pulsar-ci/ prefix. Keep it behind an authenticated private proxy for remote access. The repository is public. The live service exposes job and machine metadata and has no built-in authentication.

Each RUNNER_HOSTS entry has a unique display name, a driver (tart or fusion), and an SSH alias. A pending entry is displayed without an SSH connection, health warning or capacity contribution. Remove pending after provisioning and restart the central service. Use a separate alias with verified host keys for each controller. SSH runs in batch mode without agent forwarding.

## Runner integration

Only the monitoring machine serves HTML and stores the combined activity history. It streams a read-only Node probe over SSH to each macOS controller. No dashboard process needs to be installed or exposed on the Macs. The probe runs for the duration of the connection. Each controller needs Node on the standard Homebrew path and a working directory at ~/.local/share/lumen-tart/dashboard. The dashboard never starts virtual machines, schedules work or registers runners.

- The controller publishes ../slots.json with a Unix millisecond timestamp ts, limit (0–2), blockedUntil and slots keyed by slot number. Each occupied slot supplies repo and numeric GitHub runner ID runner. The expected launchd labels are com.lucid-softworks.pulsar-ci for Tart and com.lucid-softworks.intel-ci for Fusion.
- Tart uses ../tart and the VM names lucid-disposable-1 and lucid-disposable-2. Guest measurements come from the disposable worker process tree. Treat guest readings as untrusted estimates.
- Fusion uses vmrun -T fusion list and reads the matching VMX files in ~/Virtual Machines.localized/ci/lucid-disposable-N.vmwarevm/lucid-disposable-N.vmx for N equal to 1 or 2. It reports guest OS, virtual CPUs and configured RAM. Guest CPU, worker RSS, peak RAM, swap and pressure use the same display as Tart when VMware Tools and the guest publisher are active. This adapter has been tested with fixtures and still needs an Intel hardware check.
- The controller's jobs.json supplies GitHub metadata. The optional collector.mjs implements this contract for lucid-softworks/lumen and lucid-softworks/browser. Run it only on a trusted controller with its existing GitHub App files ../app-id and ../app.pem outside the checkout. It requests repository-scoped Actions read access. Tart collects `lucid-macos-arm64`. Set `DRIVER=fusion` for `lucid-macos-x64` and `lucid-linux-x64`. Both drivers also recognize legacy host labels. Override the defaults with a comma-separated `RUNNER_LABELS` list. Use one scheduler per pool until schedulers coordinate job assignments. The dashboard needs no GitHub credentials. The collector checks a bounded prefix of completed job logs for cache signals without saving log text.
- The first connection can import existing telemetry.json. Subsequent history is stored under state/ on the central machine. Activity rolls over after 24 hours and measured peaks after seven days. Keep host names stable as they identify history files.

## Reading the page

The combined queue lists waiting jobs only. Start estimates use the eligible machine's capacity, cooldown, recent successful runtimes and a 30 second provisioning allowance. GitHub chooses the order. Stale sources are excluded from live totals and the queue is marked partial. Previously observed completed jobs remain visible during a disconnect. Duplicate reports of a job count once. The timing table excludes cancelled jobs and invalid timestamps.

## Development

Run `npm run dev` with the dashboard service running for live updates, or `npm test` for the production build and offline tests. Deploy the generated `dist/index.html` alongside the Node service, preserving the dist directory. The single file includes scripts and styles. Update any pinned SSH probe digest when changing probe dependencies.

Use Fleet for VM details, Queue for waiting jobs, Activity for the last hour or day, Jobs for timings and history, and Errors for controller and collector events from the last 24 hours. Select a host’s error count to expand the error list with that host selected. Hover or tap the chart, or focus it and press the arrow keys, Home or End. Escape dismisses the tooltip.

Errors include only recognized event fields, never raw logs. Runner IDs link to assigned jobs. A queued request without a matching assignment is marked unconfirmed. Collectors running on a separate host require a local log feed for their errors to appear.

## Fleet preview

Synthetic jobs illustrate two connected machines. Quasar is a simulated source in this screenshot.

![Combined dashboard with Tart and Fusion hosts](docs/screenshots/after-1200-dark.png)

## Fusion guest telemetry

Build with `npm run build` on the central machine. Copy the generated `guest.sh` to `/usr/local/bin/runner-metrics` in each clean Fusion base image, mode 0755. Install VMware Tools for macOS or open-vm-tools and procps for Linux. Verify that the unprivileged runner user can publish GuestInfo values. Leave the host and network isolation settings intact.

In the guest startup script, wrap the existing single-use runner launch. The publisher runs in the background until the disposable VM is destroyed. It needs no Node installation, credentials or network listener.

```bash
exec /usr/local/bin/runner-metrics --run ./run.sh "$@"
```

While a job is active, `runner-metrics --sample` prints the local measurements and `runner-metrics --once` publishes one sample. On the controller, use `vmrun -T fusion readVariable "$vmx" guestVar runnerMetrics` to confirm delivery. The wire fields are Unix seconds, worker-tree RSS in MiB, aggregate CPU percentage, used swap in MiB and pressure, separated by colons. Clock skew or sample age over 15 seconds invalidates the reading. Missing tools, idle workers and invalid messages leave gaps.

The macOS payload uses the Tart sampling script. Linux uses the change in CPU counters over one second and shows the ten-second memory stall percentage from PSI where available. Guest reports are untrusted display data and never affect scheduling.
