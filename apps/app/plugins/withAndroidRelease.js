/**
 * Keeps the prebuilt android/ directory independent of the app version and the signing secrets,
 * so CI can cache it. Gradle reads both from PLAYLISTER_* project properties at build time.
 */
const { withAppBuildGradle } = require('expo/config-plugins');

const SIGNING = `
        release {
            if (project.hasProperty('PLAYLISTER_UPLOAD_STORE_FILE')) {
                storeFile file(PLAYLISTER_UPLOAD_STORE_FILE)
                storePassword PLAYLISTER_UPLOAD_STORE_PASSWORD
                keyAlias PLAYLISTER_UPLOAD_KEY_ALIAS
                keyPassword PLAYLISTER_UPLOAD_KEY_PASSWORD
            }
        }`;

/** `String.replace` that throws instead of silently doing nothing when the template changes. */
function replaceOrThrow(source, name, pattern, replacement) {
  const result = source.replace(pattern, replacement);
  if (result === source) throw new Error(`withAndroidRelease: pattern not found: ${name}`);
  return result;
}

module.exports = function withAndroidRelease(config) {
  return withAppBuildGradle(config, (cfg) => {
    let g = cfg.modResults.contents;
    if (g.includes('PLAYLISTER_UPLOAD_STORE_FILE')) return cfg;
    // Release signing config; without the properties (local builds) the release type uses debug.
    g = replaceOrThrow(g, 'signingConfigs', /signingConfigs\s*\{/, (m) => `${m}${SIGNING}`);
    g = replaceOrThrow(
      g,
      'release signingConfig',
      /(buildTypes\s*\{[\s\S]*?release\s*\{[\s\S]*?)signingConfig\s+signingConfigs\.debug/,
      "$1signingConfig project.hasProperty('PLAYLISTER_UPLOAD_STORE_FILE') ? signingConfigs.release : signingConfigs.debug",
    );
    g = replaceOrThrow(
      g,
      'versionCode',
      /versionCode\s+\d+/,
      "versionCode((project.findProperty('PLAYLISTER_VERSION_CODE') ?: '1') as Integer)",
    );
    g = replaceOrThrow(
      g,
      'versionName',
      /versionName\s+"[^"]*"/,
      "versionName(project.findProperty('PLAYLISTER_VERSION_NAME') ?: '0.0.0')",
    );
    g = replaceOrThrow(
      g,
      'android block',
      /android\s*\{/,
      (m) => `${m}\n    lint { checkReleaseBuilds false }`,
    );
    cfg.modResults.contents = g;
    return cfg;
  });
};
