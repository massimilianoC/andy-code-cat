#!/bin/sh
# Entrypoint of the API image (api and worker services): the process never runs as root.
#
# Started as root (the default), it gives the API's own storage folders to the image's non-root
# user `node` (uid 1000), then drops to that user for good with su-exec.
# - Only the folders LocalFileStorage writes (STORAGE_DIRS below), never the data root itself nor
#   anything else in it: a stack may keep MongoDB, MinIO or certificates under the same ./data, and
#   those belong to their own services.
# - Existing deployments have these folders owned by root: the first start after the upgrade
#   changes the owner of what is not already node's (owner only: modes, contents and nginx's read
#   access to www/ are unchanged). Later starts change nothing, unless a root `docker exec` left
#   files behind, which are then given back.
# Started as another user (compose `user:`), it changes nothing and runs the command as that user.
#
# Page capture refuses to start Chromium as root in production (infra/capture/captureBrowser.ts).
set -eu

APP_USER=node
STORAGE_DIRS="uploads exports workspaces www profiles thumbnails"

if [ "$(id -u)" = "0" ]; then
    data_dir="${DATA_DIR:-/workspace/data}"
    case "$data_dir" in
        /*) ;;
        *) data_dir="$(pwd)/$data_dir" ;;
    esac
    for sub in $STORAGE_DIRS; do
        mkdir -p "$data_dir/$sub"
        # -xdev: stay on that file system. chown -h: a symlink is re-owned itself, never its target.
        find "$data_dir/$sub" -xdev \( ! -user "$APP_USER" -o ! -group "$APP_USER" \) -exec chown -h "$APP_USER:$APP_USER" {} +
    done
    export HOME=/home/node
    exec su-exec "$APP_USER:$APP_USER" "$@"
fi

exec "$@"
