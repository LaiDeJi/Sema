# How writing-feedback products present feedback — and what transfers to Sema

**Method note.** Sources are the products' own help centers, product pages, engineering blogs, and live journal entries. Where I could not verify a behavior in a primary source, I say so. In the product sections, bullets are **observed**; a closing "Read" line is my **inference**. The fit judgments in §2 are analysis, not observed fact.

---

## 1. Findings per product

### Grammarly

**Observed**

- **Mark style.** Every detected issue gets a coloured underline in the text — "a red, blue, green, or purple underline", plus gray for style-guide issues — with colour encoding the category family ([Editor guide](https://support.grammarly.com/hc/en-us/articles/360003474732-Grammarly-Editor-user-guide)).
- **Density is limited per surface, not per sentence.** In Google Docs only correctness (red) and style-guide (gray) suggestions are drawn inline at all; clarity/engagement/delivery live only in the sidebar ([Google Docs support](https://support.grammarly.com/hc/en-us/articles/115000090991-Does-Grammarly-support-Google-Docs)). In small text fields, suggestions are shown **one at a time** from a floating card after clicking the badge, with the count on the widget ([browser extension](https://support.grammarly.com/hc/en-us/articles/5321259769357-I-don-t-see-the-full-list-of-suggestions-when-using-the-Grammarly-browser-extension)).
- **Density is also gated by confidence.** Grammarly's engineers describe withholding clarity/conciseness suggestions below a confidence threshold: "a model that would tell us whether we felt confident enough about a suggestion to cross that threshold and show it" ([engineering blog](https://www.grammarly.com/blog/engineering/accepting-multiple-suggestions)).
- **Navigation.** The sidebar "will guide you through suggestions starting at the top of the document"; clicking a card locates the underlined phrase ([Editor guide](https://support.grammarly.com/hc/en-us/articles/360003474732-Grammarly-Editor-user-guide)). The sidebar is grouped by _kind of improvement_ ("Fix spelling and grammar", "Rewrite for clarity"), not by position ([grouped suggestions](https://www.grammarly.com/blog/product/grouped-writing-suggestions)).
- **Hover vs click.** Hover the underline → a small card appears; click it → the change is applied. In the full editor, click a card → the card expands with Accept / Dismiss / Learn more ([Windows/Mac guide](https://support.grammarly.com/hc/en-us/articles/4412816078349-Grammarly-for-Windows-and-Grammarly-for-Mac-user-guide)).
- **Explanation and fix.** The card shows the offending phrase, a one-line diagnosis, and the replacement ("It appears that so is not the right word in this context. Consider replacing it"). "Learn more" expands a longer explanation of the issue ([Editor guide](https://support.grammarly.com/hc/en-us/articles/360003474732-Grammarly-Editor-user-guide)).
- **Application.** Click Accept → "Grammarly will apply it automatically to your text"; bulk Accept exists on paid tiers ([Editor guide](https://support.grammarly.com/hc/en-us/articles/360003474732-Grammarly-Editor-user-guide)). Suggestions are rebased and hidden when the user fixes the span themselves ([engineering blog](https://www.grammarly.com/blog/engineering/how-suggestions-work-grammarly-editor)).
- **Tone/level.** Tone is a separate, whole-text channel: an emoji on the widget, active at 150–2,000 characters, click for detail ([Windows/Mac guide](https://support.grammarly.com/hc/en-us/articles/4412816078349-Grammarly-for-Windows-and-Grammarly-for-Mac-user-guide)); per-sentence tone _suggestions_ exist only on paid plans ([support](https://support.grammarly.com/hc/en-us/articles/10674801783309-How-do-Grammarly-s-tone-suggestions-work)). Tone is never a field on an issue card.

**Read.** Grammarly's real answer to density is: _do not put everything in the text_. Inline marks are reserved for the highest-confidence categories, the rest is a list, and navigation is one-at-a-time from the top. Colour is the category system — which Sema cannot copy.

### DeepL Write

**Observed**

- **Mark style.** Two panes: source left, improved text right, "changes are marked in green"; a "Show changes" toggle reveals the diff ([Use DeepL Write](https://support.deepl.com/hc/en-us/articles/11673757647388-Use-DeepL-Write)).
- **No issue model.** There are no per-issue cards, categories, spans, or explanations. The user clicks a word to get "Replace word" or "Rephrase sentence" alternatives ([Customize your text](https://support.deepl.com/hc/en-us/articles/9710730337820-Customize-your-text-with-DeepL-Write)); alternatives appear under the text for short texts, in a dropdown otherwise ([Select alternatives](https://support.deepl.com/hc/en-us/articles/4407359201938-Select-alternatives)).
- **Density.** Handled by collapsing everything into one revised text plus a global diff toggle. There is no "many issues in this paragraph" problem because there are no issues.
- **Tone/level.** Style and tone are _inputs_, not feedback: Simple / Business / Academic / Casual and Enthusiastic / Friendly / Confident / Diplomatic, applied to the whole text with Apply / Reset ([Customize your text](https://support.deepl.com/hc/en-us/articles/9710730337820-Customize-your-text-with-DeepL-Write)). "Corrections only" is one of the editing tools ([deepl.com/write](https://www.deepl.com/en/write)).
- **Application.** Wholesale: the improved text replaces the source; "Shorten" offers several versions and the user clicks Replace or Discard ([Customize your text](https://support.deepl.com/hc/en-us/articles/9710730337820-Customize-your-text-with-DeepL-Write)). Editing earlier text can invalidate later adjustments ([Select alternatives](https://support.deepl.com/hc/en-us/articles/4407359201938-Select-alternatives)).
- **Why absent.** DeepL's help center documents no per-change explanation; the only explanatory surfaces are the green diff and the alternative lists.

**Read.** DeepL is the purest "rewrite" model: excellent diff rendering, zero pedagogy. It is also the exact shape of interaction Sema's rules forbid — one output pane that stands in for the user's text.

### LangCorrect

**Observed**

- **Mark style.** Entries are corrected **sentence by sentence**; inside a sentence the original is struck through and the replacement inserted inline: `~~de la~~ <ins>des</ins>` crêpes ([home](https://www.langcorrect.com/)).
- **Explanation and fix are one unit.** Each corrected sentence can carry a short note in the learner's language or the target language — e.g. « Crêpes » est pluriel, on dit « des » ([home](https://www.langcorrect.com/)). Notes are optional; a correct sentence gets "No change suggested" instead of a mark ([entry](https://langcorrect.com/journals/mc8s8m0g/wie-kann-man-seinen-aktiven-wortschatz-bereichern)).
- **Category tags.** Correctors tag each sentence with a free-ish label — Grammar, Spelling, Word Choice, Style and Tone, Naturalness, Conjunction, Agreement appear in real entries ([entry](https://langcorrect.com/journals/h80e8bxa/how-do-i-use-my-corrections)).
- **Density.** There is no inline hover layer at all: corrections are a second rendering of the text, read sentence by sentence. The entry page offers **"By sentence" / "By corrector"** views and a Correction Settings panel with _Group by: User / Sentence / Side by side_, _Hide deletions_, _Only show inserted text_ ([entry](https://langcorrect.com/journals/mc8s8m0g/wie-kann-man-seinen-aktiven-wortschatz-bereichern)). Side-by-side comparison is a paid feature ([pricing](https://langcorrect.com/pricing)).
- **Multiple correctors = parallel versions.** "Every sentence collects its own corrections. Read them sentence by sentence to compare what each native speaker caught" ([home](https://www.langcorrect.com/)). Corrector cards carry "Looks good" marks with notes ([changelog](https://langcorrect.com/changelog)).
- **Level.** CEFR appears on writing prompts (A1–C2), not on corrections ([home](https://www.langcorrect.com/)).
- **History.** The product explicitly sells "a record of every correction you've ever received: your personal error patterns, ready to review" ([home](https://www.langcorrect.com/)).

**Read.** LangCorrect has the best _teaching_ primitive in the set — struck original next to the fix, with a one-line why, per sentence — and the worst _scale_ primitive: parallel human passes and no severity, so a heavily corrected entry becomes a pile.

### italki Notebook

**Observed**

- **Format.** A Notebook entry is a journal text; corrections arrive as free-text posts that reproduce the text with `~~deletions~~` and inline replacements, plus prose explanation, often appended at the end ([example correction](https://www.italki.com/en/post/exercise-1076659)).
- **Official description.** "Native speakers read your writing and suggest corrections, often explaining why something sounds unnatural" ([italki blog](https://www.italki.com/en/blog/what-is-italki)).
- **No structure.** In the corrections I read there are no category tags, no spans, no severity, no per-issue explanation field — just formatted text. Multiple correctors produce multiple full-text versions with no merge.
- **Known failure modes, documented by users.** Character limits force a long correction into parts that post newest-first, so parts read in reverse ([discussion](https://www.italki.com/en/post/discussion-133726)); learners report being overwhelmed by 5–7 divergent corrections and unable to tell style preference from error ([discussion](https://www.italki.com/en/post/discussion-232844)); italki's own how-to warns that "the text contains too many mistakes" makes people skip your entry ([how-to](https://www.italki.com/en/post/discussion-204748)).
- **Tone/level.** None structured; register comments live inside prose.

**Read.** italki proves the diff format works for humans and that unstructured volume destroys it. The lesson for Sema is the opposite of "add more issues".

### HiNative

**Observed**

- **Unit of feedback is one sentence/utterance, not a document.** The "Does this sound natural?" template adds a four-way poll — Natural / A little unnatural / Unnatural / I don't understand — plus free-text answers that typically quote and rewrite the sentence ([question page](https://hinative.com/questions/236687)).
- **Marking.** No inline marks in a document; the premium page says the template lets users "mark up your text" ([premium](https://hinative.com/premium)), but the structured signal is the poll, and corrections are answers in a thread.
- **Explanation.** Human, variable length, in whichever language the answerer chooses; often several alternative phrasings rather than one fix.
- **Level/tone.** Naturalness rating, not CEFR; nothing per-issue.

**Read.** HiNative is a _holistic judgement_ product: fast, low-stakes, no coverage guarantee. It is useful as a contrast — a single number with no span and no why is strictly less than what Sema's contract already carries.

### Writefull

**Observed**

- **Mark style.** In Word, "the problematic word(s) … is/are shown in bold and underlined in red"; the replacement is "highlighted in green with a percentage number" that expresses model confidence ([Writefull for Word guide, PDF](https://knihovna.cvut.cz/files/navody/Writefull_for_Word_User_Guide.pdf)).
- **Layout and navigation.** Suggestions sit in a right-hand panel; clicking a card locates the suggestion in the text; the user can accept individual edits or "Accept (n)" for the whole sentence, reject the sentence, Shift-click to block a suggestion permanently, and toggle tracked changes with a `~~S~~` control ([Writefull for Word user guide](https://help.writefull.com/writefull-for-word--user-guide)).
- **Hover vs click.** In Overleaf, suggestions appear on underlined text and are opened by clicking; accept/reject per edit or per sentence ([Overleaf guide](https://help.writefull.com/writefull-for-overleaf--user-guide)).
- **Density and intensity.** Two feedback levels — Proofread (grammar, spelling, vocabulary, punctuation, style) and Full Edit (adds word order, phrasing, clarity, brevity, tone) ([launch pack, PDF](https://www.ek.szte.hu/uploads/hirek/2023/ejou/Writefull_for_Institutions_Launch_Pack_szte.pdf)).
- **Tone.** Tone is handled by rewrite tools ("Make Scientific", "Paraphrase", "Make Concise"), not by a meter ([Word user guide](https://help.writefull.com/writefull-for-word--user-guide)).
- **Explanation.** There is a fix and a confidence number, but no L1 explanation layer.

**Read.** Writefull is the closest structural match to Sema — span, card, fix, panel — and demonstrates two things worth stealing: an explicit _intensity_ setting, and a "block this kind of suggestion" gesture. It accepts into the document, which Sema must not do.

---

## 2. Pattern tables

Product key: **G** Grammarly · **D** DeepL Write · **L** LangCorrect · **i** italki Notebook · **H** HiNative · **W** Writefull.

### 2.1 Marking and density

| Pattern                            | G                                                                               | D                           | L                                                     | i                                          | H                     | W                                            |
| ---------------------------------- | ------------------------------------------------------------------------------- | --------------------------- | ----------------------------------------------------- | ------------------------------------------ | --------------------- | -------------------------------------------- |
| Mark lives on the span in the text | coloured underline                                                              | green diff in a second pane | strikethrough + insert in a corrected copy            | strikethrough + insert in a corrected post | none (poll + answers) | red underline                                |
| Category encoded visually          | 4–5 underline colours                                                           | none                        | text tag per sentence                                 | none                                       | none                  | none                                         |
| All issues shown at once           | yes, but inline limited to correctness/style guide in Docs; list holds the rest | n/a (one output)            | yes, all sentences                                    | yes, whole text                            | yes, whole thread     | yes, all cards                               |
| Explicit density control           | confidence gating; one-at-a-time in small fields; list view in long docs        | diff toggle only            | by-sentence view, hide deletions, side-by-side (paid) | none                                       | none                  | Proofread vs Full Edit; track-changes toggle |
| Positive / "no error" state        | none                                                                            | none                        | "No change suggested"; "Looks good" + note            | none                                       | "Natural" vote        | none                                         |

### 2.2 Explanation, navigation, application

| Pattern             | G                                                               | D                                       | L                                                 | i                                           | H                                | W                                      |
| ------------------- | --------------------------------------------------------------- | --------------------------------------- | ------------------------------------------------- | ------------------------------------------- | -------------------------------- | -------------------------------------- |
| Explanation surface | short diagnosis on card, "Learn more" expands                   | none                                    | one-line note under the sentence, in L1 or target | prose at end of post, or inline parentheses | free-text answer                 | none                                   |
| Fix surface         | replacement on card                                             | alternatives dropdown / rephrase list   | inline `~~old~~ new`                              | inline `~~old~~ new`                        | rewritten sentence in the answer | green replacement + confidence %       |
| Move between issues | sequential from top of document; card click locates span        | none                                    | by sentence / by corrector                        | scroll the post                             | scroll answers                   | scroll panel; card click locates span  |
| Apply               | click Accept, or bulk Accept                                    | replace whole text / Replace in Shorten | copy corrected text                               | copy corrected text                         | copy answer                      | accept edit, accept sentence, or none  |
| Tone / level        | whole-text emoji tone meter; per-sentence tone suggestions paid | style & tone as input presets           | CEFR on prompts only                              | prose comments                              | 4-way naturalness vote           | intensity mode; tone via rewrite tools |

### 2.3 Fit with Sema

| Pattern                                           | Fit                                     | Adaptation Sema needs                                                                                                                                  |
| ------------------------------------------------- | --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Span-anchored mark in the text                    | **Fits — core**                         | Mark the issue's `start`/`end`; keep `quote` as the click target's accessible label.                                                                   |
| 4–5 underline colours as category code            | **Does not fit**                        | One red only (`--feedback` #a63d30 in `styles.css`). Category must be a _label_, never a hue.                                                          |
| All issues marked simultaneously                  | **Fits with adaptation**                | Strong red for the active issue, hairline `--feedback-line` for the rest; cap strong marks per paragraph; "show all" toggle.                           |
| Confidence gating of low-value suggestions        | **Fits with adaptation**                | Sema's `IssueSchema` has no severity/confidence field; gating must be positional/UI-only today. Adding a field is a contract decision, not a UI tweak. |
| Hover to preview                                  | **Fits with adaptation — preview only** | Hover shows quote + category; click commits. Never put `explanationL1` in a hover card (too long, and keyboard/touch users lose it).                   |
| Card = quote + diagnosis + fix, with "Learn more" | **Fits**                                | Collapsed: category + quote + `suggestedFix`. Expanded: `explanationL1`. This is already the contract's shape.                                         |
| Inline `~~old~~ new` diff                         | **Fits with adaptation**                | Render the diff _inside the card_, not in the document. In the document, only underline.                                                               |
| Sidebar list in document order                    | **Fits**                                | The right rail already exists at 356 px (`inspector-pane.tsx`); default order by `start`, with optional group-by-category.                             |
| Group/filter by category                          | **Fits with adaptation**                | Group by exact category string from the current feedback run; never canonicalise free-form categories into a taxonomy, and never merge across runs.    |
| Sequential review with counter                    | **Fits**                                | "3 of 12", j/k, document order; do not auto-move the user's cursor or scroll while they type.                                                          |
| Per-sentence Accept / bulk Accept                 | **Does not fit**                        | Violates "never auto-apply". Primary action is Copy; optional "select span" so the user types the fix themselves.                                      |
| Whole-text improved pane                          | **Does not fit**                        | No per-issue why, and it substitutes a model's text for the user's. A full rewrite may only be a copyable suggestion.                                  |
| Confidence % on each suggestion                   | **Does not fit**                        | No field; and a percentage reads as a grade, which fights the "informative level" stance.                                                              |
| Track-changes toggle                              | **Fits with adaptation**                | Becomes "show all marks / focus current issue" — a visibility control, not an edit control.                                                            |
| Whole-text tone or level indicator                | **Fits with adaptation**                | `estimatedLevel` belongs in the summary popover only, after a length threshold, labelled as an impression. Never per-card.                             |
| Naturalness poll                                  | **Does not fit**                        | Coarser than the existing contract; a per-document score would read as a verdict.                                                                      |
| Positive "no change" marking                      | **Fits with adaptation**                | Only if sentence segmentation exists; otherwise a summary count derived from spans.                                                                    |
| Error-pattern memory                              | **Fits — differentiating**              | Journal-backed "seen 4×" chip on the card, read via IPC.                                                                                               |
| Parallel corrector versions                       | **Does not fit**                        | One model, one feedback run; and the documented overwhelm is a warning against volume.                                                                 |

---

## 3. What transfers to Sema

Each entry is a pattern worth taking, with the adaptation it needs.

1. **Anchor ↔ card two-way sync.** Grammarly and Writefull both let a card locate its span and a span open its card ([G](https://support.grammarly.com/hc/en-us/articles/360003474732-Grammarly-Editor-user-guide), [W](https://help.writefull.com/writefull-for-word--user-guide)). _Adaptation:_ clicking a card selects the issue's `start`/`end` in TipTap and scrolls it into view; clicking a mark focuses the card. Suppress programmatic scrolling while the user is typing, or a background refetch will yank the page.

2. **A review queue with a counter, in document order.** Grammarly's default is "guide you through suggestions starting at the top"; Writefull's panel scrolls in order. _Adaptation:_ "3 of 12", j/k, ends in a neutral "reviewed" state — not a congratulation, and not a score. Do not auto-advance the editor cursor; the queue moves the _inspector_, not the user's caret.

3. **Progressive disclosure: the card is the unit, the explanation is the payload.** Grammarly's "Learn more" is the exact mechanic ([G](https://support.grammarly.com/hc/en-us/articles/360003474732-Grammarly-Editor-user-guide)). _Adaptation:_ collapsed card = L1 category + target-language `quote` + `suggestedFix`; expanded = `explanationL1`. Set `lang` on each run (target vs. L1) so zh-CN and Latin text each get correct font fallback and line-breaking — the editor already does this for sample text (`lang="en"` in `editor-pane.tsx`).

4. **Diff inside the card, never in the document.** LangCorrect's `~~old~~ new` plus a one-line why is the strongest teaching device in the survey ([L](https://www.langcorrect.com/)); Grammarly and Writefull both show the replacement beside the diagnosis. _Adaptation:_ render `~~quote~~ → suggestedFix` inside the card with the struck text in `--feedback-soft`/`--feedback-line` and the fix in ink; a Copy button as the only action. The document itself is never rewritten.

5. **Two-tier marks plus a visibility control.** Grammarly deliberately keeps most categories out of the inline layer ([G](https://support.grammarly.com/hc/en-us/articles/115000090991-Does-Grammarly-support-Google-Docs)) and gates low-confidence suggestions before rendering them ([G](https://www.grammarly.com/blog/engineering/accepting-multiple-suggestions)); Writefull exposes a track-changes toggle. _Adaptation:_ with one red and no severity field, make **the active issue** the only fully saturated mark; render the rest as a hairline in `--feedback-line`. Add "show all marks". A 100-word A2 text with 15 issues must not read as a failed page — that is the single biggest risk of the one-red rule. _(Inference.)_

6. **Category is typography, not colour.** Grammarly's category system _is_ its palette, which Sema cannot have; LangCorrect shows the alternative — a text tag beside the sentence ([L](https://langcorrect.com/journals/h80e8bxa/how-do-i-use-my-corrections)). _Adaptation:_ a small L1 category label (mono/small-caps, `text-ink-3`) at the top of each card; group and count by exact string from the current run. Never build a cross-run taxonomy — the contract says categories are LLM-derived per language pair.

7. **Whole-text level is a separate, delayed, clearly-labelled signal.** Grammarly's tone emoji is whole-text only and needs 150 characters before it appears ([G](https://support.grammarly.com/hc/en-us/articles/4412816078349-Grammarly-for-Windows-and-Grammarly-for-Mac-user-guide)); DeepL treats tone as an input preset, not a judgement ([D](https://support.deepl.com/hc/en-us/articles/9710730337820-Customize-your-text-with-DeepL-Write)). _Adaptation:_ show `estimatedLevel` in the existing summary popover (`FeedbackSchema.summaryL1` is already capped at 200 chars), only after a minimum word count, phrased as an impression ("this reads around B1"), never as a badge on the title and never on a card.

8. **Journal memory on the card.** LangCorrect sells "a record of every correction you've ever received: your personal error patterns" ([L](https://www.langcorrect.com/)), which is Sema's journal/stats loop. _Adaptation:_ a quiet "seen 4×" chip read from the append-only journal via IPC. This turns one correction into a pattern without another model call, and it is the thing no competitor in this survey can do because they do not own a local journal.

9. **A positive state, used sparingly.** LangCorrect's "No change suggested" and "Looks good" marks ([L](https://langcorrect.com/changelog)) keep a corrected page from being purely negative. _Adaptation:_ in review mode, a sentence with no overlapping spans passes by silently; if you want an explicit marker, derive it from spans rather than adding a field. Keep it quiet — a green tick would introduce a second semantic colour.

**One structural note.** Sema already has the layout these products converge on: a ~680 px text column plus a 356 px right rail (`editor-pane.tsx`, `inspector-pane.tsx`). The open design questions are not layout but three specifics — _how many marks are allowed to be loud_, _what order the card reads in_, and _what the one action is_. Everything above is an answer to those three.

---

## 4. What Sema must not copy

- **Accept / bulk Accept** (Grammarly, Writefull). Directly violates "never auto-apply". Note the distinction: the _user_ may still edit their text — the app just must not do it. Copy, plus optional span selection, is the compliant ceiling.
- **The whole-text improved pane** (DeepL Write). It collapses every issue into one output, carries no per-issue why, and replaces the user's authorship with the model's.
- **Multi-hue category underlines** (Grammarly). Sema has exactly one red; a second hue would break the paper palette and imply a severity system the contract does not have.
- **Hover-only cards** (Grammarly's small-field mode). Long `explanationL1` text cannot live in a hover, and hover-only excludes keyboard and touch.
- **Parallel correction passes** (LangCorrect, italki). With one model it is moot, but the documented learner overwhelm is a warning: cap what is loud, and never present equivalent alternatives as separate issues.
- **A naturalness score** (HiNative). A single number with no span and no why is a downgrade from what Sema already stores, and reads as a verdict on the writer.

---

## Sources

**Grammarly** — [Editor guide](https://support.grammarly.com/hc/en-us/articles/360003474732-Grammarly-Editor-user-guide) · [Windows/Mac guide](https://support.grammarly.com/hc/en-us/articles/4412816078349-Grammarly-for-Windows-and-Grammarly-for-Mac-user-guide) · [Microsoft Office guide](https://support.grammarly.com/hc/en-us/articles/115000091672-How-does-Grammarly-for-Microsoft-Office-work) · [browser extension](https://support.grammarly.com/hc/en-us/articles/5321259769357-I-don-t-see-the-full-list-of-suggestions-when-using-the-Grammarly-browser-extension) · [list view](https://support.grammarly.com/hc/en-us/articles/13109812751117-Can-I-change-how-many-suggestions-I-see-at-a-time) · [Google Docs](https://support.grammarly.com/hc/en-us/articles/115000090991-Does-Grammarly-support-Google-Docs) · [grouped suggestions](https://www.grammarly.com/blog/product/grouped-writing-suggestions) · [how suggestions work](https://www.grammarly.com/blog/engineering/how-suggestions-work-grammarly-editor) · [bulk accept / confidence gating](https://www.grammarly.com/blog/engineering/accepting-multiple-suggestions) · [tone suggestions](https://support.grammarly.com/hc/en-us/articles/10674801783309-How-do-Grammarly-s-tone-suggestions-work) · [tone detector](https://www.grammarly.com/blog/product/tone-detector-mobile/)

**DeepL Write** — [Use DeepL Write](https://support.deepl.com/hc/en-us/articles/11673757647388-Use-DeepL-Write) · [Customize your text](https://support.deepl.com/hc/en-us/articles/9710730337820-Customize-your-text-with-DeepL-Write) · [Select alternatives](https://support.deepl.com/hc/en-us/articles/4407359201938-Select-alternatives) · [product page](https://www.deepl.com/en/write)

**LangCorrect** — [home](https://www.langcorrect.com/) · [corrected entry with "No change suggested"](https://langcorrect.com/journals/mc8s8m0g/wie-kann-man-seinen-aktiven-wortschatz-bereichern) · [entry with category tags](https://langcorrect.com/journals/h80e8bxa/how-do-i-use-my-corrections) · [pricing](https://langcorrect.com/pricing) · [changelog](https://langcorrect.com/changelog)

**italki Notebook** — [official description](https://www.italki.com/en/blog/what-is-italki) · [example correction](https://www.italki.com/en/post/exercise-1076659) · [corrector pain points](https://www.italki.com/en/post/discussion-133726) · [learner overwhelm](https://www.italki.com/en/post/discussion-232844) · [how-to](https://www.italki.com/en/post/discussion-204748)

**HiNative** — [naturalness poll example](https://hinative.com/questions/236687) · [premium templates](https://hinative.com/premium)

**Writefull** — [Word user guide](https://help.writefull.com/writefull-for-word--user-guide) · [Overleaf user guide](https://help.writefull.com/writefull-for-overleaf--user-guide) · [Word guide PDF (red/green, confidence %)](https://knihovna.cvut.cz/files/navody/Writefull_for_Word_User_Guide.pdf) · [Proofread vs Full Edit](https://www.ek.szte.hu/uploads/hirek/2023/ejou/Writefull_for_Institutions_Launch_Pack_szte.pdf)

**Sema (read-only)** — `packages/shared/src/feedback.ts` (`IssueSchema`: `quote`, `start`, `end`, `category`, `suggestedFix`, `explanationL1`; `FeedbackSchema.summaryL1` max 200, `estimatedLevel`) · `packages/app/src/renderer/src/components/studio/inspector-pane.tsx` (356 px right rail) · `packages/app/src/renderer/src/styles.css` (`--feedback: #a63d30`, `--feedback-soft`, `--feedback-line`).
