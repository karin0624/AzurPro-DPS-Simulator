import { execFileSync } from "node:child_process";
import {
  chmodSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";

const directory = "src/simulation/verified";
const temp = mkdtempSync(join(directory, ".dafny-"));
try {
  for (const name of [
    "BattleClock",
    "EventQueue",
    "Marks",
    "Cooldowns",
    "Charge",
    "Branches",
    "Pruning",
    "Selection",
    "DamageTotals",
  ]) {
    const source = join(directory, `${name}.dfy`);
    const target = join(directory, `${name}.js`);
    const output = join(temp, `${name}.js`);
    const report = join(temp, `${name}.txt`);
    execFileSync("dafny", ["audit", source, "--report-file", report], {
      stdio: "inherit",
    });
    const findings = readFileSync(report, "utf8");
    if (findings) throw new Error(findings);

    execFileSync(
      "dafny",
      [
        "translate",
        "js",
        source,
        "--verify-included-files",
        "--enforce-determinism",
        "--boogie",
        "/normalizeDeclarationOrder:0",
        "-o",
        output,
      ],
      { stdio: "inherit" },
    );
    const code =
      readFileSync(output, "utf8").replaceAll("\r\n", "\n") +
      `\nexport const { ${name} } = _module;\n`;
    if (process.argv.includes("--write")) {
      writeFileSync(output, code);
      chmodSync(output, 0o444);
      renameSync(output, target);
    } else if (readFileSync(target, "utf8") !== code) {
      throw new Error(
        `${target} が検証結果と一致しません。npm run generate:verified で再生成してください。`,
      );
    }
  }
} finally {
  rmSync(temp, { recursive: true, force: true });
}
