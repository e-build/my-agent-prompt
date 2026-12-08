import { existsSync, readFileSync, realpathSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, extname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

interface Syntax {
	line: string;
	lineAfterSpace?: boolean;
	blocks: [open: string, close: string][];
	strings: string[];
	docstrings?: boolean;
}

interface Comment {
	line: number;
	text: string;
}

interface CommentPatch {
	added: Map<number, string>;
	removed: Map<number, string>;
}

const C_STYLE: Syntax = { line: "//", blocks: [["/*", "*/"]], strings: ['"""', '"', "'", "`"] };
const HASH: Syntax = { line: "#", lineAfterSpace: true, blocks: [], strings: ['"', "'"] };
const PYTHON: Syntax = { ...HASH, strings: ['"""', "'''", '"', "'"], docstrings: true };
const SQL: Syntax = { line: "--", blocks: [["/*", "*/"]], strings: ["'", '"', "`"] };

const SYNTAX_BY_EXTENSION = new Map<string, Syntax>([
	...["ts", "tsx", "js", "jsx", "mjs", "cjs", "java", "kt", "kts", "groovy", "gradle", "scala"].map(
		(ext): [string, Syntax] => [ext, C_STYLE],
	),
	...["go", "rs", "swift", "dart", "c", "h", "cc", "cpp", "hpp", "cs"].map((ext): [string, Syntax] => [ext, C_STYLE]),
	...["rb", "sh", "bash", "zsh"].map((ext): [string, Syntax] => [ext, HASH]),
	["py", PYTHON],
	["sql", SQL],
]);

const DIRECTIVES = [
	/^#!/,
	/^\/\/go:|\+build|nolint/,
	/^\/\/\/\s*<(reference|amd-)/,
	/eslint-|@ts-|prettier-ignore|biome-ignore|deno-lint-ignore|(istanbul|c8|v8) ignore/,
	/@(vitest|jest)-environment|@vite-ignore|webpack[A-Z]\w*:|sourceMappingURL/,
	/noinspection|@formatter:|ktlint-|NOSONAR|language=/,
	/clang-format|swiftlint:|shellcheck|rubocop:|frozen_string_literal/,
	/noqa|type:\s*ignore|pylint:|pyright:|mypy:|ruff:|isort:|fmt:\s*(off|on|skip)|-\*-\s*coding/,
	/SPDX-License-Identifier|copyright/i,
];
const GIVEN_WHEN_THEN = /^(\/\/|#)\s*(given|when|then)(\s*[&\/,]\s*(given|when|then))*$/i;
const BLOCK_DECORATION = /^[*/'"]+$/;
const MAX_LISTED = 40;

const rulesPath = join(dirname(fileURLToPath(import.meta.url)), "rules.md");
const tempRoots = new Set([tmpdir(), "/tmp", "/var/tmp"].flatMap((path) => {
	try {
		return [resolve(path), realpathSync(path)];
	} catch {
		return [resolve(path)];
	}
}));

function stringEnd(source: string, start: number, quote: string): number {
	const multiline = quote.length > 1 || quote === "`";
	for (let i = start + quote.length; i < source.length; i++) {
		if (source[i] === "\\") i++;
		else if (source.startsWith(quote, i)) return i + quote.length;
		else if (source[i] === "\n" && !multiline) return i;
	}
	return source.length;
}

function findComments(source: string, syntax: Syntax): Comment[] {
	const comments: Comment[] = [];
	let line = 1;
	let i = 0;

	const take = (end: number, kind: "code" | "line" | "block") => {
		const lines = source.slice(i, end).split("\n");
		if (kind !== "code") {
			lines.forEach((raw, offset) => {
				const text = raw.trim();
				if (text && !(kind === "block" && BLOCK_DECORATION.test(text))) comments.push({ line: line + offset, text });
			});
		}
		line += lines.length - 1;
		i = end;
	};

	while (i < source.length) {
		const quote = syntax.strings.find((candidate) => source.startsWith(candidate, i));
		if (quote) {
			const startsStatement = source.slice(source.lastIndexOf("\n", i - 1) + 1, i).trim() === "";
			const isDocstring = syntax.docstrings === true && quote.length === 3 && startsStatement;
			take(stringEnd(source, i, quote), isDocstring ? "block" : "code");
			continue;
		}
		const block = syntax.blocks.find(([open]) => source.startsWith(open, i));
		if (block) {
			const close = source.indexOf(block[1], i + block[0].length);
			take(close < 0 ? source.length : close + block[1].length, "block");
			continue;
		}
		// `$#` and `${#items[@]}` in shell are not comments, so `#` only counts after whitespace.
		const afterSpace = i === 0 || /\s/.test(source[i - 1]);
		if (source.startsWith(syntax.line, i) && (!syntax.lineAfterSpace || afterSpace)) {
			const newline = source.indexOf("\n", i);
			take(newline < 0 ? source.length : newline, "line");
			continue;
		}
		// Skipping the escaped character keeps `/\/\//` regex literals from reading as `//`.
		if (source[i] === "\\" && source[i + 1] !== "\n") {
			i += 2;
			continue;
		}
		if (source[i] === "\n") line++;
		i++;
	}
	return comments;
}

function syntaxOf(file: string): Syntax | undefined {
	return SYNTAX_BY_EXTENSION.get(extname(file).slice(1).toLowerCase());
}

function readSource(file: string): string {
	try {
		return readFileSync(file, "utf8");
	} catch {
		return "";
	}
}

function resolveToolPath(path: string, cwd: string): string {
	const cleaned = path.replace(/^@/, "");
	if (cleaned === "~" || cleaned.startsWith("~/")) return join(homedir(), cleaned.slice(1));
	return resolve(cwd, cleaned);
}

function isWithin(file: string, root: string): boolean {
	const path = relative(root, file);
	return path !== ".." && !path.startsWith(`..${sep}`) && !isAbsolute(path);
}

function isExternalTemp(file: string, cwd: string): boolean {
	if (![...tempRoots].some((root) => isWithin(file, root))) return false;
	if (isWithin(file, cwd)) return false;
	for (let dir = resolve(cwd); ; dir = dirname(dir)) {
		if (existsSync(join(dir, ".git"))) return !isWithin(file, dir);
		if (dirname(dir) === dir) return true;
	}
}

function displayPath(file: string, cwd: string): string {
	return isWithin(file, cwd) ? relative(cwd, file) : file;
}

function patchLines(patch: string): CommentPatch {
	const added = new Map<number, string>();
	const removed = new Map<number, string>();
	let before = 0;
	let after = 0;
	let inHunk = false;
	for (const line of patch.split("\n")) {
		const hunk = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(line);
		if (hunk) {
			before = Number(hunk[1]);
			after = Number(hunk[2]);
			inHunk = true;
		} else if (inHunk) {
			if (line[0] === "+") added.set(after++, line.slice(1).trimEnd());
			if (line[0] === "-") removed.set(before++, line.slice(1).trimEnd());
			if (line[0] === " ") {
				before++;
				after++;
			}
		}
	}
	return { added, removed };
}

function commentsOnPatchLines(comments: Comment[], source: string, changed: Map<number, string>): Comment[] {
	const lines = source.split("\n");
	return comments.filter(({ line }) => changed.has(line) && changed.get(line) === lines[line - 1]?.trimEnd());
}

function countTexts(comments: Comment[]): Map<string, number> {
	const counts = new Map<string, number>();
	for (const comment of comments) counts.set(comment.text, (counts.get(comment.text) ?? 0) + 1);
	return counts;
}

function newComments(before: string, after: string, syntax: Syntax, patch?: CommentPatch): Comment[] {
	const existing = findComments(before, syntax);
	const current = findComments(after, syntax);
	const remaining = countTexts(patch ? commentsOnPatchLines(existing, before, patch.removed) : existing);
	const usesGivenWhenThen = existing.some(({ text }) => GIVEN_WHEN_THEN.test(text));
	const candidates = patch ? commentsOnPatchLines(current, after, patch.added) : current;
	return candidates.filter((comment) => {
		const unmatched = remaining.get(comment.text) ?? 0;
		if (unmatched > 0) {
			remaining.set(comment.text, unmatched - 1);
			return false;
		}
		if (usesGivenWhenThen && GIVEN_WHEN_THEN.test(comment.text)) return false;
		return !DIRECTIVES.some((directive) => directive.test(comment.text));
	});
}

function buildNotice(path: string, comments: Comment[]): string {
	const shown = comments.slice(0, MAX_LISTED);
	const omitted = comments.length - shown.length;
	return [
		`[comment-cleanup] 새 주석 ${comments.length}개 · <comment_rules> 확인`,
		[path, ...shown.map((comment) => `  ${comment.line}: ${comment.text}`)].join("\n"),
		...(omitted > 0 ? [`그 외 ${omitted}개 생략 · 같은 기준으로 확인`] : []),
	].join("\n\n");
}

export default function (pi: ExtensionAPI) {
	const pending = new Map<string, string>();

	pi.on("before_agent_start", (event) => {
		pending.clear();
		event.systemPromptOptions.sections.comment_rules = readFileSync(rulesPath, "utf8").trim();
	});

	pi.on("tool_call", (event, ctx) => {
		if (event.toolName !== "edit" && event.toolName !== "write") return;
		const path = (event.input as { path?: unknown }).path;
		if (typeof path !== "string") return;
		const file = resolveToolPath(path, ctx.cwd);
		if (!syntaxOf(file) || isExternalTemp(file, ctx.cwd)) return;
		pending.set(event.toolCallId, readSource(file));
	});

	pi.on("tool_result", (event, ctx) => {
		const before = pending.get(event.toolCallId);
		pending.delete(event.toolCallId);
		if (before === undefined || event.isError || (event.toolName !== "edit" && event.toolName !== "write")) return;
		const path = event.input.path;
		if (typeof path !== "string") return;
		const file = resolveToolPath(path, ctx.cwd);
		const syntax = syntaxOf(file);
		if (!syntax) return;

		const details = event.details as { patch?: unknown } | undefined;
		const patch = event.toolName === "edit" && typeof details?.patch === "string" ? patchLines(details.patch) : undefined;
		if (patch?.added.size === 0) return;
		const after = event.toolName === "write" && typeof event.input.content === "string" ? event.input.content : readSource(file);
		const comments = newComments(before, after, syntax, patch);
		if (comments.length === 0) return;
		return {
			content: [...event.content, { type: "text", text: buildNotice(displayPath(file, ctx.cwd), comments) }],
		};
	});
}
