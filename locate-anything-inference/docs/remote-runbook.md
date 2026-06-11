# Remote Runbook

## Host

```text
nvidia@192.168.31.223
```

## Service

```text
/home/nvidia/locate-anything/inference_api
```

## Start

```bash
cd /home/nvidia/locate-anything/inference_api
./scripts/start_api.sh
```

## Stop

```bash
cd /home/nvidia/locate-anything/inference_api
./scripts/stop_api.sh
```

## Status

```bash
cd /home/nvidia/locate-anything/inference_api
./scripts/status_api.sh
curl -s http://127.0.0.1:8080/v1/health
```

## Logs

```bash
tail -f /home/nvidia/locate-anything/inference_api/logs/api_server.log
```

## Manual API Checks

```bash
curl -s http://127.0.0.1:8080/v1/health | python3 -m json.tool
curl -s http://127.0.0.1:8080/v1/capabilities | python3 -m json.tool
```

From the local development machine, bypass HTTP proxies for the LAN address:

```bash
curl --noproxy '*' -s http://192.168.31.223:8080/v1/health | python3 -m json.tool
curl --noproxy '*' -s http://192.168.31.223:8080/v1/capabilities | python3 -m json.tool
```

## Sync From Local

Do not edit files directly on the AGX. Edit locally, then sync:

```bash
sshpass -p 'nvidia' rsync -av \
  --exclude logs/ \
  --exclude '__pycache__/' \
  --exclude '*.pyc' \
  -e 'ssh -o StrictHostKeyChecking=no -o UserKnownHostsFile=/tmp/codex_known_hosts' \
  <repo>/locate-anything-inference/ \
  nvidia@192.168.31.223:/home/nvidia/locate-anything/inference_api/
```

Replace `<repo>` with the local workspace root, for example:

```text
/home/rick/desktop/locate-anything
```
