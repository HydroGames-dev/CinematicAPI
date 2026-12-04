/**
 * Tiny syntax highlighter for the code shown on this site (php, json, yaml, commands, bash, js).
 * Each language is a list of [className, regex] rules tried in order at the current position.
 * Output is escaped HTML with <span class="tok-..."> wrappers.
 */

const escape = (text) => text.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));

const PHP_KEYWORDS = 'abstract|array|as|bool|break|case|catch|class|const|continue|declare|default|do|echo|else|elseif|enum|extends|false|final|float|fn|for|foreach|function|if|implements|instanceof|int|interface|match|mixed|namespace|new|null|private|protected|public|readonly|return|self|static|string|switch|throw|true|try|use|void|while|yield|parent|callable|iterable|object';

const LANGUAGES = {
	php: [
		['comment', /\/\/[^\n]*|#(?!\[)[^\n]*|\/\*[\s\S]*?\*\//y],
		['meta', /<\?php|\?>/y],
		['string', /"(?:\\[\s\S]|[^"\\])*"|'(?:\\[\s\S]|[^'\\])*'/y],
		['variable', /\$[A-Za-z_][A-Za-z0-9_]*/y],
		['number', /\b\d+(?:\.\d+)?(?:e[+-]?\d+)?\b/iy],
		['keyword', new RegExp(`\\b(?:${PHP_KEYWORDS})\\b`, 'y')],
		['type', /\b[A-Z][A-Za-z0-9_]*\b/y],
		['function', /\b[a-z_][A-Za-z0-9_]*(?=\s*\()/y],
		['attr', /\b[a-z_][A-Za-z0-9_]*(?=:\s)/y],
	],
	json: [
		['key', /"(?:\\.|[^"\\])*"(?=\s*:)/y],
		['string', /"(?:\\.|[^"\\])*"/y],
		['number', /-?\b\d+(?:\.\d+)?(?:e[+-]?\d+)?\b/iy],
		['keyword', /\b(?:true|false|null)\b/y],
	],
	yaml: [
		['comment', /#[^\n]*/y],
		['key', /[A-Za-z_][\w.-]*(?=\s*:(?:\s|$))/y],
		['string', /"(?:\\.|[^"\\])*"|'(?:[^']|'')*'/y],
		['number', /-?\b\d+(?:\.\d+)?\b/y],
		['keyword', /\b(?:true|false|null|yes|no|op)\b/y],
	],
	command: [
		['comment', /#[^\n]*/y],
		['keyword', /\/[a-z]+/y],
		['key', /[a-z_]+(?==)/y],
		['variable', /@[a-z]+(?::[^\s,]+)?/y],
		['number', /-?\b\d+(?:\.\d+)?\b/y],
		['string', /"(?:\\.|[^"\\])*"/y],
	],
	bash: [
		['comment', /#[^\n]*/y],
		['string', /"(?:\\.|[^"\\])*"|'[^']*'/y],
		['keyword', /\b(?:cd|mkdir|cp|mv|php|composer|git|unzip|curl|wget)\b/y],
		['variable', /\$[A-Za-z_][A-Za-z0-9_]*/y],
	],
	js: [
		['comment', /\/\/[^\n]*|\/\*[\s\S]*?\*\//y],
		['string', /"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`/y],
		['number', /\b\d+(?:\.\d+)?\b/y],
		['keyword', /\b(?:const|let|var|function|return|if|else|for|of|in|new|class|import|from|export|await|async|true|false|null|undefined)\b/y],
	],
};
LANGUAGES.javascript = LANGUAGES.js;
LANGUAGES.sh = LANGUAGES.bash;
LANGUAGES.shell = LANGUAGES.bash;
LANGUAGES.yml = LANGUAGES.yaml;
LANGUAGES.mcfunction = LANGUAGES.command;

/** Returns highlighted HTML (escaped). Unknown languages are only escaped. */
export function highlight(code, lang) {
	const rules = LANGUAGES[(lang || '').toLowerCase()];
	if (!rules) return escape(code);
	let out = '';
	let plain = '';
	let pos = 0;
	while (pos < code.length) {
		let matched = false;
		for (const [cls, regex] of rules) {
			regex.lastIndex = pos;
			const m = regex.exec(code);
			if (m && m[0].length > 0) {
				if (plain) { out += escape(plain); plain = ''; }
				out += `<span class="tok-${cls}">${escape(m[0])}</span>`;
				pos += m[0].length;
				matched = true;
				break;
			}
		}
		if (!matched) {
			// skip a whole word at once so keywords are not matched inside identifiers
			const word = /[A-Za-z0-9_]+|[\s\S]/y;
			word.lastIndex = pos;
			const m = word.exec(code);
			plain += m[0];
			pos += m[0].length;
		}
	}
	if (plain) out += escape(plain);
	return out;
}

export const supportedLanguages = Object.keys(LANGUAGES);
