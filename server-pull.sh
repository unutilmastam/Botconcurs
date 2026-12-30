#!/usr/bin/env bash
# cPanel Git "main" branchni klonlagan bo'lsa ham cron ishlashi uchun.
# Birinchi ishga tushishda skript "deploy" branchga o'tadi; keyin o'sha branchdagi server-pull.sh ishlaydi.
exec bash "$(dirname "$0")/scripts/server-pull.sh" "$@"
