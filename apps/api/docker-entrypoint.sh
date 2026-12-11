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
        # A folder that cannot be created or re-owned (a dangling link, NFS root_squash, a file removed
        # while api and worker start together) is reported, never a reason to keep the container down:
        # the API then reports its own write errors (B4b review N2).
        if ! mkdir -p "$data_dir/$sub"; then
            echo "[entrypoint] warning: cannot create $data_dir/$sub" >&2
            continue
        fi
        # -xdev: stay on that file system. chown -h: a symlink is re-owned itself, never its target.
        find "$data_dir/$sub" -xdev \( ! -user "$APP_USER" -o ! -group "$APP_USER" \) -exec chown -h "$APP_USER:$APP_USER" {} + \
            || echo "[entrypoint] warning: some files in $data_dir/$sub could not be given to $APP_USER" >&2
    done
    export HOME=/home/node
    exec su-exec "$APP_USER:$APP_USER" "$@"
fi

exec "$@"
