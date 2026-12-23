{ pkgs, ... }:
{
  packages = with pkgs; [ nodejs_22 git ];
  env.NEXT_TELEMETRY_DISABLED = "1";
  scripts.fg-install.exec = "npx --yes npm@11.6.0 ci && npm run upstream";
  scripts.fg-dev.exec = "npm run dev";
  scripts.fg-check.exec = "npm run check";
  enterTest = "npm run check";
}
