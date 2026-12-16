import rehypeShikiFromHighlighter from "@shikijs/rehype/core";
import { MarkdownHooks, type Options } from "react-markdown";
import { createHighlighter } from "shiki";
import { createJavaScriptRegexEngine } from "shiki/engine/javascript";

type Transformer = ReturnType<typeof rehypeShikiFromHighlighter>;

// One highlighter for the whole app, created on first use, with the JavaScript regex engine (no WASM) and no
// language loaded: each language is fetched as its own chunk the first time a code block uses it.
let transformer: Promise<Transformer> | undefined;
const getTransformer = () =>
  (transformer ??= createHighlighter({
    themes: ["github-light", "github-dark"],
    langs: [],
    engine: createJavaScriptRegexEngine(),
  }).then((highlighter) =>
    rehypeShikiFromHighlighter(highlighter, {
      themes: { light: "github-light", dark: "github-dark" },
      defaultColor: "light",
      lazy: true,
      fallbackLanguage: "text",
    }),
  ));

function rehypeHighlight() {
  return async (...args: Parameters<Transformer>) => (await getTransformer())(...args);
}

// Raw HTML in the text is not rendered (no rehype-raw), so stored bodies cannot inject markup.
const rehypePlugins: Options["rehypePlugins"] = [rehypeHighlight];

/** The only way to render markdown (task and learning bodies) in the app. */
export function Markdown({ children }: { children: string }) {
  return (
    <div className="markdown flex flex-col gap-3 leading-relaxed">
      <MarkdownHooks rehypePlugins={rehypePlugins} fallback={<p className="whitespace-pre-wrap">{children}</p>}>
        {children}
      </MarkdownHooks>
    </div>
  );
}
