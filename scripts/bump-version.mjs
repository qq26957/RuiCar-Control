/**
 * 打包前自动递增版本号：
 * - package.json 的 version（x.y.z 的 patch 位 +1）
 * - android/app/build.gradle 的 versionCode（+1）与 versionName（同步 package.json 的 version）
 * 由 package.json 的 cap:apk 脚本在构建前调用。
 */
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const pkgPath = resolve(root, "package.json");
const gradlePath = resolve(root, "android/app/build.gradle");

const pkg = JSON.parse(readFileSync(pkgPath, "utf8"));
const prevVersion = String(pkg.version || "1.0.0");
const match = prevVersion.match(/^(\d+)\.(\d+)\.(\d+)/);
if (!match) {
  console.error(
    `[bump-version] package.json version 格式无法解析: ${prevVersion}`,
  );
  process.exit(1);
}
const nextVersion = `${match[1]}.${match[2]}.${Number(match[3]) + 1}`;
pkg.version = nextVersion;
writeFileSync(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`);

let gradle = readFileSync(gradlePath, "utf8");
const codeMatch = gradle.match(/versionCode\s+(\d+)/);
const prevCode = codeMatch ? Number(codeMatch[1]) : 0;
const nextCode = prevCode + 1;
if (codeMatch) {
  gradle = gradle.replace(/versionCode\s+\d+/, `versionCode ${nextCode}`);
} else {
  gradle = gradle.replace(
    /(applicationId\s+"[^"]*")/,
    `$1\n        versionCode ${nextCode}`,
  );
}
if (/versionName\s+"[^"]*"/.test(gradle)) {
  gradle = gradle.replace(
    /versionName\s+"[^"]*"/,
    `versionName "${nextVersion}"`,
  );
} else {
  gradle = gradle.replace(
    /(versionCode\s+\d+)/,
    `$1\n        versionName "${nextVersion}"`,
  );
}
writeFileSync(gradlePath, gradle);

console.log(
  `[bump-version] 版本已更新: ${prevVersion} -> ${nextVersion} (versionCode ${prevCode} -> ${nextCode})`,
);
