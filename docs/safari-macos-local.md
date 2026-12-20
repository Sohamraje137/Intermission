# Run Intermission locally in Safari on Mac

## Fastest local test: temporary extension

This loads the extension without an Xcode project. Safari removes temporary extensions after 24 hours or when Safari quits, so re-add it when needed.

From a clone of this repo:

```sh
sh scripts/package-safari-macos.sh
```

That creates:

- `dist/intermission-safari-extension/` with `manifest.json` at the top level
- `dist/intermission-safari-extension.zip`

The package excludes the disabled YouTube reference file, tests, and build scripts.

In Safari:

1. Open Safari > Settings > Advanced.
2. Turn on **Show features for web developers**.
3. Open Safari > Settings > Developer.
4. Click **Add Temporary Extension...**.
5. Select `dist/intermission-safari-extension.zip` or the `dist/intermission-safari-extension` folder.
6. Approve the unsigned extension prompt if Safari shows one.
7. In Safari > Settings > Extensions, make sure Intermission is enabled.
8. Open Hulu, Disney+, Peacock, Max, Netflix, or Prime Video. When Safari asks for website access, choose **Always Allow on This Website** for the streaming site.
9. Play something with ads. The popup should show the site, then **Ad break, muted** during an ad.

If the popup says **Not on a supported site**, reload the streaming tab after granting website access.

## Persistent local app build with Xcode

Use this when you do not want the temporary extension to expire.

Requirements: a Mac with Xcode installed.

```sh
sh scripts/package-safari-macos.sh --xcode
```

Then:

1. Open the generated project under `safari-macos/`.
2. Select the Intermission app target.
3. In Signing & Capabilities, choose **Sign to Run Locally** and leave Team as None for local testing.
4. Select the Intermission Extension target and repeat the signing choice.
5. In Safari > Settings > Developer, turn on **Allow unsigned extensions**. Safari resets this when it quits.
6. Run the app from Xcode.
7. Enable Intermission in Safari > Settings > Extensions and grant website access on each streaming site.

Review the generated native wrapper before distributing it: no extra entitlements, no network code, and no third-party dependencies.
