# Writing-length requirements by language

**Research note for Sema · 2026-11-25 · branch `main`**

Scope: the word- and character-count requirements that official exam boards and standards bodies publish for writing tasks, plus what those numbers imply for a language-learning writing app. Every number below is tied to the organisation that owns it: exam-board format pages, official sample papers and specifications, and the standards documents themselves. Secondary summaries, prep-school blogs and “model answer” sites were not used. Pages were fetched on 2026-11-25. Where a board publishes no count, that is recorded as a finding rather than filled in from memory. Two access caveats: the Instituto Cervantes exam site was offline for maintenance during this research, so DELE counts come from archived copies of Cervantes' own guide PDFs; and ETS is mid-transition between TOEFL writing formats, which is called out in §2.

**Bottom line, in seven points**

1. **The CEFR sets no lengths.** The CEFR level descriptions define what a learner can do with a text, not how long it should be. Every number in this note comes from an exam board, not from A1–C2.
2. **The same CEFR level means very different volumes.** At B2, a Cambridge writing task is 140–190 words; a DELE B2 task is 150–180 words _per task_ (300–360 for the section); telc B2 is “at least 150”; Goethe B2 is roughly 250 across two tasks. At C1 the spread is 220–260 (Cambridge) to 400–470 (DELE).
3. **The counting unit is a language convention, not just a script property.** Chinese and Japanese count characters (字), Korean counts characters (자) even though Korean is written with spaces, and European exams count words. None of the boards examined publishes a counting rule, so hyphens, numbers and punctuation are undefined at the edges.
4. **Hard minima are the exception.** Most boards publish a range or an approximation (“circa”, “about”, “entre … y …”). Explicit under-length penalties exist (DELE, Goethe A2), but IELTS explicitly does not penalise over-length, and Cambridge/DELF only bound the task.
5. **Several major exams publish no writing target at all.** JLPT has no writing section; TOEFL's current public Writing page publishes task types but no counts; DALF C2, telc B1 and TORFL publish no target length in the materials reachable here.
6. **Counts cluster by task type, not by level.** Short transactional writing is 25–150 words/字; exam essays start around 140–250; advanced essays run 250–450; only C2-level long-form tasks (DELE C2, HSK 7–9, TOPIK II Q54) reach 600–950 units.
7. **For Sema, length must be data.** One global “words per document” setting would be wrong for every CJK profile and for every exam preset. Store unit + kind (minimum / range / approximate) + source per language, level and task.

---

## 1. What “word count” means when the script has no spaces

The Unicode Standard's text-segmentation annex is explicit that default word boundaries are not reliable for the scripts most relevant here:

> “For example, reliable detection of word boundaries in languages such as Thai, Lao, Chinese, or Japanese requires the use of dictionary lookup or other mechanisms, analogous to English hyphenation.”
> — [Unicode Standard Annex #29, §4](https://www.unicode.org/reports/tr29/)

ICU's break-iterator documentation says the same at the implementation level: “For some languages that don't normally use spaces between words, break iterators are able to supplement the rules with dictionary based breaking. Some languages, Thai or Lao, for example, use a dictionary for both word and line breaking. Others, such as Japanese, use a dictionary for word breaking, but not for line breaking.” — [ICU User Guide, Boundary Analysis](https://unicode-org.github.io/icu/userguide/boundaryanalysis/break-rules.html)

That is why the exam boards do not all count the same thing:

| Unit                                        | Used by                                                      | What it counts                                            | Source                                                                                                                                                                                                |
| ------------------------------------------- | ------------------------------------------------------------ | --------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **word** (word, mot, Wort, palabra, parola) | IELTS, TOEFL, Cambridge, DELF/DALF, Goethe, telc, DELE, CELI | space-delimited tokens in the board's unstated convention | e.g. [IELTS](https://ielts.org/take-a-test/test-types/ielts-academic-test/ielts-academic-format-writing), [DELF B2](https://www.france-education-international.fr/diplome/delf-tout-public/niveau-b2) |
| **字** (zì)                                 | HSK (Chinese)                                                | Chinese characters                                        | [HSK sample papers](https://hsk-sample-1409982902.cos.ap-beijing.myqcloud.com/HSK3.0.zip)                                                                                                             |
| **자** (ja)                                 | TOPIK (Korean)                                               | Korean characters                                         | [TOPIK 문항 구성](https://www.topik.go.kr/HMENU0/HMENU00017.do)                                                                                                                                       |

Two consequences matter for software:

- **Korean proves the unit is conventional, not typographic.** Korean uses spaces between eojeol, so a whitespace tokenizer _could_ count “words” — but TOPIK still specifies 자 (characters). A generic word counter would report a different number from the one the exam uses.
- **No board publishes a counting rule.** Whether “don't” is one word, whether a number is a word, whether punctuation is included in 字, and whether spaces count in 자 are all unspecified in the public documents. Any app that displays an exact count is making a policy choice the board has not made.

For Thai there is no exam-board count in this note at all; any “word” figure requires dictionary segmentation, and any character figure is a different metric from the European word counts.

---

## 2. English

### 2.1 IELTS

| Test / task                                   | Length                 | Status  | Time    | Source                                                                                                                                               |
| --------------------------------------------- | ---------------------- | ------- | ------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| Academic Task 1 (describe visual information) | **at least 150 words** | minimum | ~20 min | [IELTS, Academic Writing format](https://ielts.org/take-a-test/test-types/ielts-academic-test/ielts-academic-format-writing)                         |
| Academic Task 2 (discursive essay)            | **at least 250 words** | minimum | ~40 min | same page                                                                                                                                            |
| General Training Task 1 (letter)              | **at least 150 words** | minimum | ~20 min | [IELTS, General Training Writing format](https://ielts.org/take-a-test/test-types/ielts-general-training-test/ielts-general-training-format-writing) |
| General Training Task 2 (essay)               | **at least 250 words** | minimum | ~40 min | same page                                                                                                                                            |

IELTS is unusually explicit about the consequence of length. On Task 1: “If your answer is too short, there may not be enough evidence of the language features needed in order to award higher bands. While you will not be penalised for writing more than 150 words, you should remember that a longer Task 1 answer may mean that you have less time to spend on Task 2, which contributes twice as much to your Writing band score.” Task 2 carries the same wording for 250 words. So the number is a **minimum for band eligibility**, not a hard cut-off, and there is no over-length penalty.

### 2.2 TOEFL iBT

ETS's public page and its most recent published practice materials do not cover the same task set.

| Task                                              | Length                 | Status                                   | Time   | Source                                                                                                                |
| ------------------------------------------------- | ---------------------- | ---------------------------------------- | ------ | --------------------------------------------------------------------------------------------------------------------- |
| Integrated Writing (2023 format)                  | **150–225 words**      | typical / “effective response will be”   | 20 min | [ETS, TOEFL iBT Writing Practice Questions (PDF)](https://www.ets.org/pdfs/toefl/toefl-ibt-writing-practice-sets.pdf) |
| Writing for an Academic Discussion (2023 format)  | **at least 100 words** | stated minimum for an effective response | 10 min | same PDF                                                                                                              |
| Current Writing section (page fetched 2026-11-25) | **no count published** | —                                        | —      | [ETS, TOEFL iBT Writing Section](https://www.ets.org/toefl/test-takers/ibt/about/content/writing.html)                |

The current ETS page lists three task types — **Build a Sentence**, **Write an Email**, and **Write for an Academic Discussion** — and gives no word counts. The practice-set PDF, which says it aligns with “TOEFL iBT tests administered on or after July 26, 2023”, is the only ETS document reached here that states numbers. Treat the 100-word figure as the best-supported ETS number for the discussion task, and treat the email task's length as **unpublished**. Sema should not invent one.

### 2.3 Cambridge English

All five exams' counts are published on Cambridge's own exam-format pages, as ranges for the higher levels and minima for A2 Key.

| Exam (CEFR)         | Task                                                      | Length                   | Status      | Source                                                                                                        |
| ------------------- | --------------------------------------------------------- | ------------------------ | ----------- | ------------------------------------------------------------------------------------------------------------- |
| A2 Key (A2)         | Part 6: email or note                                     | **25 words or more**     | minimum     | [Cambridge, A2 Key format](https://www.cambridgeenglish.org/exams-and-tests/key/exam-format/)                 |
| A2 Key (A2)         | Part 7: story from three pictures                         | **35 words or more**     | minimum     | same page                                                                                                     |
| B1 Preliminary (B1) | Part 1: email; Part 2: article or story                   | **about 100 words** each | approximate | [Cambridge, B1 Preliminary format](https://www.cambridgeenglish.org/exams-and-tests/preliminary/exam-format/) |
| B2 First (B2)       | Part 1: essay; Part 2: article/email/letter/review/report | **140–190 words** each   | range       | [Cambridge, B2 First format](https://www.cambridgeenglish.org/exams-and-tests/first/exam-format/)             |
| C1 Advanced (C1)    | Part 1: essay; Part 2: letter/proposal/report/review      | **220–260 words** each   | range       | [Cambridge, C1 Advanced format](https://www.cambridgeenglish.org/exams-and-tests/advanced/exam-format/)       |
| C2 Proficiency (C2) | Part 1: essay on two texts                                | **240–280 words**        | range       | [Cambridge, C2 Proficiency format](https://www.cambridgeenglish.org/exams-and-tests/proficiency/exam-format/) |
| C2 Proficiency (C2) | Part 2: article/letter/report/review                      | **280–320 words**        | range       | same page                                                                                                     |

Note the shape: Cambridge's _minimum_ at A2 and _approximate_ at B1 become a _bounded range_ from B2 upward. The public format pages give the range as the task specification; they do not describe a separate length penalty.

### 2.4 What the CEFR itself says

Nothing about length. The Council of Europe's CEFR level pages describe written production qualitatively (what a learner can write, for whom, with what degree of fluency), and no length figure appears on the level-description page. — [Council of Europe, The CEFR Levels](https://www.coe.int/en/web/common-european-framework-reference-languages/level-descriptions); the full Companion Volume is at [rm.coe.int](https://rm.coe.int/common-european-framework-of-reference-for-languages-learning-teaching/16809ea0d4).

This is the single most important negative finding in the note: **the CEFR publishes no A1–C2 word-count table**. Any such table is an extrapolation from exams, and should be labelled as one.

---

## 3. Chinese — HSK 3.0

HSK changed in 2026. The current syllabus is the nine-level “HSK 3.0”, published by the Center for Language Education and Cooperation (中外语言交流合作中心) in November 2025 and implemented from July 2026; the exam is administered by CTI. The counts below come from CTI's official sample papers distributed with that syllabus, not from the previous six-level HSK.

| Level   | Writing section        | Task                                           | Length                            | Status               | Source                  |
| ------- | ---------------------- | ---------------------------------------------- | --------------------------------- | -------------------- | ----------------------- |
| HSK 1   | none                   | —                                              | —                                 | —                    | HSK（一级）样卷         |
| HSK 2   | 书写, 10 items, 10 min | character/sentence completion                  | no passage; no 字数 rule          | —                    | HSK（二级）样卷         |
| HSK 3   | 书写, 10 items, 20 min | character fill-in + sentences from given words | no passage; no 字数 rule          | —                    | HSK（三级）样卷         |
| HSK 4   | 写作, 6 items, 25 min  | short passage on a set topic                   | **不少于 80 字** (≥80 characters) | minimum              | HSK（四级）样卷, Q70    |
| HSK 5   | 写作, 2 items, 40 min  | picture prompt                                 | **不少于 100 字**                 | minimum              | HSK（五级）样卷, Q71    |
| HSK 5   | same                   | topic essay (an attempt and how it felt)       | **不少于 200 字**                 | minimum              | HSK（五级）样卷, Q72    |
| HSK 6   | 写作, 2 items, 45 min  | practical writing (roommate-wanted notice)     | **不少于 150 字**                 | minimum              | HSK（六级）样卷, Q81    |
| HSK 6   | same                   | topic essay (science and human development)    | **不少于 300 字**                 | minimum              | HSK（六级）样卷, Q82    |
| HSK 7–9 | 写作, 2 items, 55 min  | chart description and analysis                 | **不少于 200 字**, 15 min         | minimum + time limit | HSK（七—九级）样卷, Q81 |
| HSK 7–9 | same                   | argumentative essay on a quotation             | **不少于 600 字**, 40 min         | minimum + time limit | HSK（七—九级）样卷, Q82 |

Sources: the syllabus PDF ([新版HSK考试大纲](https://hsk.cn-bj.ufileos.com/3.0/%E6%96%B0%E7%89%88HSK%E8%80%83%E8%AF%95%E5%A4%A7%E7%BA%B21219.pdf)) and the official sample-paper archive ([HSK3.0.zip](https://hsk-sample-1409982902.cos.ap-beijing.myqcloud.com/HSK3.0.zip)), both linked from [chinesetest.cn/HSK](https://www.chinesetest.cn/HSK). Figures are quoted from the PDFs inside the zip: `HSK（四级）样卷.pdf`, `HSK（五级）样卷.pdf`, `HSK（六级）样卷.pdf`, `HSK（七—九级）样卷.pdf`.

Two things to flag:

- **The previous six-level HSK is being replaced.** Learners and prep materials will still quote the old counts; those numbers are not in the 2026 syllabus and are not recorded here. Do not mix them with the new ones.
- **The unit is 字, not “words”.** HSK 4–6 are composition tasks with explicit minima; HSK 2–3 are sentence-level and publish no passage length at all. There is no official HSK-to-CEFR mapping on the syllabus pages reached, so any HSK↔CEFR alignment in Sema is a product assumption.

---

## 4. Japanese — JLPT

The JLPT has no writing section, and the Japan Foundation says so directly.

> “Does the JLPT include a conversation or composition test?” — “No, neither is currently included.”
> “With the introduction of the reference indication of the CEFR level, will there be any changes to the JLPT test contents? … There are currently no plans to add conversation/speaking or composition/writing tests.”
> — [JLPT FAQ](https://www.jlpt.jp/e/faq/index.html)

The same FAQ states that the JLPT's “Language Knowledge (Vocabulary/Grammar)”, “Reading” and “Listening” correspond to the CEFR's linguistic and receptive skills, and do **not** cover “Production (speaking, writing)” or “Interaction”.

Implication: **there is no Japanese exam-board word or character count to import.** Japanese writing is conventionally counted in characters (字), but that convention is not a JLPT requirement. Any Japanese length target in Sema is necessarily a product choice.

---

## 5. Korean — TOPIK

TOPIK splits into TOPIK I (levels 1–2) and TOPIK II (levels 3–6). Only TOPIK II has writing.

| Exam / item           | Task                                | Length           | Status     | Source                                                          |
| --------------------- | ----------------------------------- | ---------------- | ---------- | --------------------------------------------------------------- |
| TOPIK I               | listening + reading only            | —                | no writing | [TOPIK 시험 소개](https://www.topik.go.kr/HMENU0/HMENU00016.do) |
| TOPIK II, items 51–52 | sentence completion                 | no stated length | —          | [TOPIK 문항 구성](https://www.topik.go.kr/HMENU0/HMENU00017.do) |
| TOPIK II, item 53     | intermediate-level explanatory text | **200–300자**    | range      | same page                                                       |
| TOPIK II, item 54     | advanced-level argumentative essay  | **600–700자**    | range      | same page                                                       |

The official structure page describes the writing section as four 서답형 items worth 100 points, with “작문형: 2문항(200~300자 정도의 중급 수준 설명문 1문항, 600~700자 정도의 고급 수준 논술문 1문항)”. The 110-minute first session covers listening and writing; reading is a separate 70-minute session.

Note the unit again: **자**, not 단어 (words), even though Korean is space-delimited. The page does not state whether spaces are included in the 자 count.

---

## 6. French — DELF / DALF

France Éducation International publishes the counts directly on each level's exam page. All DELF counts are **minimums** (“minimum”), and the DALF C1 synthesis is the rare **maximum**.

| Diploma (CEFR) | Task                                           | Length                        | Status  | Source                                                                                           |
| -------------- | ---------------------------------------------- | ----------------------------- | ------- | ------------------------------------------------------------------------------------------------ |
| DELF A1        | form-filling exercise + short message          | **40 mots minimum** (message) | minimum | [FEI, DELF A1](https://www.france-education-international.fr/diplome/delf-tout-public/niveau-a1) |
| DELF A2        | two texts                                      | **60 mots minimum each**      | minimum | [FEI, DELF A2](https://www.france-education-international.fr/diplome/delf-tout-public/niveau-a2) |
| DELF B1        | one text                                       | **160 mots minimum**          | minimum | [FEI, DELF B1](https://www.france-education-international.fr/diplome/delf-tout-public/niveau-b1) |
| DELF B2        | one text                                       | **250 mots minimum**          | minimum | [FEI, DELF B2](https://www.france-education-international.fr/diplome/delf-tout-public/niveau-b2) |
| DALF C1        | synthesis of documents                         | **220–240 mots maximum**      | maximum | [FEI, DALF C1](https://www.france-education-international.fr/article/dalf-c1?langue=fr)          |
| DALF C1        | argumentative text                             | **250 mots minimum**          | minimum | same page                                                                                        |
| DALF C2        | structured text from a dossier of ~2,000 words | **no count published**        | —       | [FEI, DALF C2](https://www.france-education-international.fr/article/dalf-c2?langue=fr)          |

DALF C1's two-task structure is worth copying in a product: one task has a ceiling, the other a floor. DALF C2 is a reminder that a C2 task can be defined entirely by source material and time (3 h 30), with no length figure at all.

---

## 7. German — Goethe-Institut and telc

German boards state lengths as approximations (“circa”, “etwa”) and minima (“mindestens”), and they differ from each other at the same level.

### 7.1 Goethe-Institut

| Exam (CEFR)          | Task                                 | Length                             | Status      | Time              | Source                                                                                                           |
| -------------------- | ------------------------------------ | ---------------------------------- | ----------- | ----------------- | ---------------------------------------------------------------------------------------------------------------- |
| Goethe-Zertifikat A1 | short message (Part 2)               | **ca. 30 Wörter**                  | approximate | 20 min (module)   | [Goethe A1 Modellsatz](https://bfu.goethe.de/a1_sd1/schreiben.php)                                               |
| Goethe-Zertifikat A2 | Part 1: SMS/informal message         | **20–30 Wörter** (50–70 total)     | range       | 30 min (module)   | [Goethe A2 Modellsatz (PDF)](https://www.goethe.de/pro/relaunch/prf/materialien/A2/A2_Modellsatz_Erwachsene.pdf) |
| Goethe-Zertifikat A2 | Part 2: semi-formal email            | **30–40 Wörter**                   | range       | same              | same PDF                                                                                                         |
| Goethe-Zertifikat B1 | Part 1: email                        | **ca. 80 Wörter**                  | approximate | 20 min            | [Goethe B1 Modellsatz](https://bfu.goethe.de/b1_mod/schreiben.php)                                               |
| Goethe-Zertifikat B1 | Part 2: discussion post              | **ca. 80 Wörter**                  | approximate | 25 min            | same page                                                                                                        |
| Goethe-Zertifikat B1 | Part 3: email                        | **ca. 40 Wörter**                  | approximate | 15 min            | same page                                                                                                        |
| Goethe-Zertifikat B2 | Part 1: forum post                   | **ca. 150 Wörter**                 | approximate | 75 min total      | [Goethe B2 Modellsatz](https://bfu.goethe.de/b2_mod_2MX6/schreiben.php)                                          |
| Goethe-Zertifikat B2 | Part 2: formal message               | **ca. 100 Wörter**                 | approximate | same              | same page                                                                                                        |
| Goethe-Zertifikat C1 | Part 1: discussion post              | **ca. 230 Wörter**                 | approximate | 75 min total      | [Goethe C1 Modellsatz](https://bfu.goethe.de/c1mod/)                                                             |
| Goethe-Zertifikat C1 | Part 2: complaint/message            | **ca. 120 Wörter**                 | approximate | same              | same page                                                                                                        |
| Goethe-Zertifikat C2 | Part 2: detailed reader's letter     | **ca. 350 Wörter**                 | approximate | 60 min for Part 2 | [Goethe C2 Modellsatz](https://bfu.goethe.de/c2_mod/schreiben.php)                                               |
| Goethe-Zertifikat C2 | Part 1: rewrite a short presentation | **no count** (transformation task) | —           | 20 min            | same page                                                                                                        |

The A2 sample paper also documents the penalty: a text “weniger als 50 % (10 Wörter in Teil 1; 15 Wörter in Teil 2) der geforderten Wortanzahl oder Thema verfehlt” scores zero on the task-fulfilment criterion. That is the clearest published under-length rule found in this research, and it applies at A2.

### 7.2 telc

| Exam (CEFR)     | Task                                                | Length                    | Status      | Time   | Source                                                                                                              |
| --------------- | --------------------------------------------------- | ------------------------- | ----------- | ------ | ------------------------------------------------------------------------------------------------------------------- |
| telc Deutsch B1 | one informal/semi-formal email, four content points | **no count published**    | —           | 30 min | [telc B1 mock exam (PDF in zip)](https://www.telc.net/fileadmin/user_upload/mock_exams/Deutsch/telc_deutsch_b1.zip) |
| telc Deutsch B2 | one task, choose A (request) or B (complaint)       | **mindestens 150 Wörter** | minimum     | 30 min | [telc B2 mock exam (PDF in zip)](https://www.telc.net/fileadmin/user_upload/mock_exams/Deutsch/telc_deutsch_b2.zip) |
| telc Deutsch C1 | one task, choose one of two topics                  | **etwa 350 Wörter**       | approximate | 70 min | [telc C1 mock exam (PDF in zip)](https://www.telc.net/fileadmin/user_upload/mock_exams/Deutsch/telc_deutsch_c1.zip) |

telc B1 is the important negative case: a CEFR B1 writing task with a time limit, content points and a rating scale, but **no published word count** in the official mock exam. A product that assumes “B1 = 150 words” is unsupported by this official B1 exam.

---

## 8. Spanish — DELE

The Instituto Cervantes publishes per-task ranges, total ranges and explicit under-length floors. Counts below are from Cervantes' official “Guía del examen” PDFs; because `examenes.cervantes.es` was under maintenance on 2026-11-25, the links are to archived copies of those same PDFs.

| Diploma (CEFR) | Task 1                                     | Task 2                                            | Total                                         | Time    | Source                                                                                                                                                         |
| -------------- | ------------------------------------------ | ------------------------------------------------- | --------------------------------------------- | ------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| DELE A1        | form: **15–25 palabras**                   | message: **30–40 palabras**                       | **45–65**                                     | 25 min  | [Guía A1 (2020), archived](https://web.archive.org/web/20250325044604id_/https://examenes.cervantes.es/sites/default/files/DELE_A1_v2020_Guia-de-examen_0.pdf) |
| DELE A2        | note/message: **60–70 palabras**           | descriptive/narrative text: **70–80 palabras**    | **130–150**                                   | 45 min  | [Guía A2 (2020), archived](https://web.archive.org/web/20200926122258id_/https://examenes.cervantes.es/sites/default/files/DELE_A2_v2020_Guia_de_examen.pdf)   |
| DELE B1        | letter/forum post: **100–120 palabras**    | composition/diary/biography: **130–150 palabras** | **230–270**                                   | 60 min  | [Guía B1 (2014 edition), archived](https://web.archive.org/web/20200926115905id_/https://examenes.cervantes.es/sites/default/files/guia_examen_dele_b1_1.pdf)  |
| DELE B2        | letter/email: **150–180 palabras**         | opinion article: **150–180 palabras**             | **300–360** (derived)                         | 80 min  | [Guía B2 (2014 edition), archived](https://web.archive.org/web/20170727012528id_/https://examenes.cervantes.es/sites/default/files/guia_examen_dele_b2_0.pdf)  |
| DELE C1        | summary + assessment: **220–250 palabras** | formal text: **180–220 palabras**                 | **400–470**                                   | 80 min  | [Guía C1 (2024), archived](https://web.archive.org/web/20241205063450id_/https://examenes.cervantes.es/sites/default/files/Guia_examen_DELE_C1_2024_0.pdf)     |
| DELE C2        | mediation: **400–450 palabras**            | notes → formal text: **200–250 palabras**         | **800–950** (3 tasks; task 3 is also 200–250) | 150 min | [Guía C2 (2024), archived](https://web.archive.org/web/20241013173101id_/https://examenes.cervantes.es/sites/default/files/Guia_examen_dele_C2_2024_1.pdf)     |

Documented floors and penalties:

- **B1:** the rating scale places the task in the lowest band at “Tarea 1: menos de 70 palabras” and “Tarea 2: menos de 90 palabras”.
- **B2:** the same mechanism at “menos de 100 palabras” for each task.
- **A1:** the scale explicitly defines bands at 30–40, 20–29 and 0–19 words for the message task, with “No se evalúa la tarea” below 20.

DELE is therefore the board with the most explicit length-to-score coupling: the range is the target, and dropping below a floor changes the score mechanically.

---

## 9. Italian — CELI

The CVCL (Università per Stranieri di Perugia) site was reachable, but its current CELI pages describe levels and tasks without publishing per-task word counts. The only primary numbers found were in CVCL's archived official past papers, which predate the current digital format.

Archived official past papers show, per task:

| Exam   | Task lengths (archived papers)                |
| ------ | --------------------------------------------- |
| CELI 1 | 70–80 words                                   |
| CELI 2 | about 50 words (announcement); 90–100 words   |
| CELI 3 | 120–180 words; 80–100 words                   |
| CELI 4 | 150–200 words; up to 250 words; 220–250 words |
| CELI 5 | 330–360 words; 90–110 words; 60–90 words      |

Sources: [CVCL CELI 1 past paper](https://web.archive.org/web/2009id_/http://www.cvcl.it/resources/Documenti/CELI1_pastpapers.pdf), [CELI 2](https://web.archive.org/web/2009id_/http://www.cvcl.it/resources/Documenti/CELI2_pastpapers.pdf), [CELI 3](https://web.archive.org/web/2009id_/http://www.cvcl.it/resources/Documenti/CELI3_pastpapers.pdf), [CELI 4](https://web.archive.org/web/2009id_/http://www.cvcl.it/resources/Documenti/CELI4_pastpapers.pdf), [CELI 5](https://web.archive.org/web/2009id_/http://www.cvcl.it/resources/Documenti/CELI5_pastpapers.pdf); current exam overview at [cvcl.it](https://www.cvcl.it/pagine/esami-celi-generici).

**Flag:** treat these as historical evidence of the scale, not as the current CELI specification. Do not ship them as a CELI preset without checking a current syllabus.

---

## 10. Russian — TORFL and ЕГЭ

### 10.1 TORFL (ТРКИ)

The public TORFL pages reached here — the Tomsk State University TORFL centre ([torfl.ru](https://torfl.ru/)) and the Pushkin Institute — publish subtest structure, times and the pass rule (at least 66% in each subtest, with one subtest allowed at 60%), but **no per-task word count**. No TORFL number is recorded in this note.

### 10.2 ЕГЭ (school-leaving exam, FIPI)

FIPI's 2027 Russian-language specification and demonstration variant state the composition volume as a hard minimum:

> “Объём сочинения – не менее 150 слов.”
> — [FIPI, демонстрационный вариант ЕГЭ 2027, русский язык](https://doc.fipi.ru/ege/demoversii-specifikacii-kodifikatory/2027/ru_11_2027.zip)

The same wording appears in the codifier, and the demo makes the consequence explicit: “Если в сочинении 149 слов или менее, то такая работа не засчитывается и оценивается по всем критериям нулём баллов, задание считается невыполненным” — 149 words or fewer scores zero. This is the clearest **academic** (non-language-learner) hard minimum in the note: 150 words for the final essay, in Russian, at the end of secondary school.

---

## 11. Arabic, Hindi, Thai and other languages

No published per-task word or character count was verified for Arabic or Hindi in the sources reachable here. Both have official exams and school curricula; neither produced a CEFR-referenced writing-length table comparable to the ones above. Thai has the additional problem from §1: “words” are not whitespace-delimited, so a Thai word count requires dictionary segmentation and is not comparable to an English word count.

Recorded as **no verified figure**, not as “no requirement exists”. If Sema ships presets for these languages, they should be marked “custom” rather than presented as exam-derived.

---

## 12. Cross-language view

The table below puts the verified numbers side by side. It deliberately does **not** force HSK and TOPIK onto CEFR levels; the European rows are grouped by the CEFR level the board itself claims.

### 12.1 European exams, per task

| Level | Smallest published task         | Largest published task                     | Examples                                                                                             |
| ----- | ------------------------------- | ------------------------------------------ | ---------------------------------------------------------------------------------------------------- |
| A1    | ~30 words (Goethe Part 2)       | 40 words (DELF A1 message; DELE A1 Task 2) | Goethe A1 ~30; DELF A1 40; DELE A1 15–25 + 30–40                                                     |
| A2    | 25 words (Cambridge Key Part 6) | 80 words (DELE A2 Task 2)                  | Cambridge 25+/35+; Goethe 20–30 + 30–40; DELF 60 + 60; DELE 60–70 + 70–80                            |
| B1    | ~80 words (Goethe Parts 1–2)    | 160 words (DELF B1 minimum)                | Cambridge ~100; Goethe ~80/~80/~40; DELF 160 (min.); DELE 100–120 + 130–150; telc B1 no count        |
| B2    | 100 words (Goethe Part 2)       | 250 words (DELF B2 minimum)                | Cambridge 140–190; Goethe ~150 + ~100; DELF 250 (min.); DELE 150–180 + 150–180; telc ≥150            |
| C1    | 120 words (Goethe Part 2)       | ~350 words (telc C1)                       | Cambridge 220–260; Goethe ~230 + ~120; DALF 220–240 max + 250 min; DELE 220–250 + 180–220; telc ~350 |
| C2    | 240 words (Cambridge Part 1)    | 450 words (DELE C2 Task 1)                 | Cambridge 240–280 + 280–320; Goethe ~350; DELE 400–450 + 200–250 + 200–250; DALF no count            |

Reading the rows by _total section volume_ rather than per task makes the spread even clearer: A2 ranges from 50–70 words (Goethe) to 130–150 (DELE); B2 from ~250 (Goethe) to 380 (Cambridge, two tasks); C2 from ~350 (Goethe) to 800–950 (DELE).

### 12.2 Chinese and Korean, by their own levels

| Exam level   | Writing volume | Unit |
| ------------ | -------------- | ---- |
| HSK 4        | ≥80            | 字   |
| HSK 5        | ≥100 + ≥200    | 字   |
| HSK 6        | ≥150 + ≥300    | 字   |
| HSK 7–9      | ≥200 + ≥600    | 字   |
| TOPIK II Q53 | 200–300        | 자   |
| TOPIK II Q54 | 600–700        | 자   |

The pattern: **advanced CJK tasks are specified in the hundreds of characters**, while advanced European tasks are specified in the hundreds of words. Because a character is not a word, the two columns are not convertible by a fixed ratio, and no board publishes one.

### 12.3 Two academic traditions, one warning

The split is not “English uses words, Chinese uses characters”. It is that **each examination tradition states length in the unit its own schooling uses**, and the unit travels with the task:

- **Space-delimited traditions (English, French, German, Spanish, Italian, Russian)** express essay length in words. Within that, the numbers are board-specific rather than national: Cambridge B2 is 140–190, DELE B2 is 150–180 per task, Goethe B2 is ~150 + ~100, DELF B2 is ≥250. There is no single “European essay length”.
- **Chinese and Korean** express it in characters (字 / 자). Korean is the proof that this is a convention rather than a consequence of missing spaces.
- **Japanese** also counts characters in general writing, but the JLPT publishes no writing task at all, so there is no exam number to anchor to.
- **Russia** is the one case in this research where a national academic minimum is published as a hard rule: 150 words for the ЕГЭ final essay, with 149 words scoring zero.

The warning follows from §1: a “600 字 = 400 words” conversion is a guess dressed as a fact. If Sema needs a cross-language comparison, it should compare _task completion against the target in the target's own unit_, not convert.

---

## 13. Hard, soft and absent: a taxonomy of length statements

Useful for Sema's data model, because these behave differently in UI and feedback.

| Kind                                               | Meaning                                                            | Examples                                                                   |
| -------------------------------------------------- | ------------------------------------------------------------------ | -------------------------------------------------------------------------- |
| **Hard minimum with a scoring consequence**        | below the floor, the task is rated down or not assessed            | DELE B1 (<70/<90), DELE B2 (<100), Goethe A2 (<50%), FIPI ЕГЭ (<150 words) |
| **Minimum for band eligibility, no penalty above** | short answers cap the achievable band; long answers are allowed    | IELTS 150/250                                                              |
| **Bounded range**                                  | the task is specified as a range; both under and over are off-spec | Cambridge B2–C2, DELE A1–C2, TOPIK Q53/Q54                                 |
| **Approximate target**                             | “circa”, “about”, “etwa” — a planning figure, not a rule           | Goethe A1–C2, telc C1, Cambridge B1                                        |
| **Minimum, no stated penalty**                     | “at least N” with no published consequence                         | DELF A1–B2, telc B2, HSK 4–6 and 7–9                                       |
| **No count published**                             | task exists, length is not specified publicly                      | JLPT, TOEFL current email task, DALF C2, telc B1, TORFL, CELI current      |

Three practical notes:

1. **“Minimum” and “target” are not interchangeable.** A Goethe B2 task is “circa 150”, not “at least 150”; a DELF B2 task is “minimum 250”. Rendering both as “150+ words” loses the board's intent.
2. **Over-length is rarely penalised, but it is sometimes off-spec.** Cambridge's range and DALF C1's synthesis maximum are real ceilings; IELTS explicitly is not.
3. **A missing number is information.** JLPT's absence is a design fact about the exam, not a gap in the research.

---

## 14. Implications for Sema

### 14.1 Model length as data, per language and task

A single `wordTarget` on a document cannot represent this domain. The minimum viable shape is:

```
lengthSpec: {
  unit: "words" | "characters",        // "字" / "자" are characters
  kind: "minimum" | "range" | "approximate" | "none",
  min?: number,
  max?: number,
  target?: number,
  source: string,                       // board + document + year
  counting: "whitespace" | "grapheme" | "icu-dictionary"
}
```

Attach it to `(targetLanguage, levelBand, taskType)`, not to the profile alone. A profile's target language is fixed, but task type varies (message vs essay), and that is where the counts differ most.

### 14.2 Ship exam presets, not a CEFR table

Because the CEFR publishes no lengths, Sema should offer named presets that quote a board: “IELTS Academic”, “Cambridge B2 First”, “Goethe B1”, “DELF B2”, “DELE B2”, “HSK 5”, “TOPIK II”. Each preset carries the verified numbers above and a source link. A generic “B2 = 250 words” default should not exist: Cambridge's B2 task is 140–190 words, while Goethe's B2 section is ~150 + ~100 across two tasks. One number cannot stand in for either.

### 14.3 Separate “exam mode” from “daily practice”

Exam tasks are timed, high-stakes and often longer than a useful daily exercise. A B2 learner does not need to write 300 words every day. Recommended practice defaults, explicitly labelled as Sema's own and derived from the smallest exam task at that band:

| Band | Practice default           | Rationale                                                 |
| ---- | -------------------------- | --------------------------------------------------------- |
| A1   | 30–60 words / 30–60 字     | matches Goethe A1 and the low end of DELE A1              |
| A2   | 50–100 words / 60–120 字   | below exam totals; enough for a message plus a short text |
| B1   | 100–160 words / 150–250 字 | one exam-length task, not a full section                  |
| B2   | 150–250 words / 250–400 字 | one Cambridge/DELE task; shorter than a full DELE section |
| C1   | 220–350 words / 400–600 字 | one advanced task; below DELE C1's 400–470 total          |
| C2   | 300–450 words / 600–800 字 | one long task; below DELE C2's 800–950 total              |

These are product defaults, not exam rules. The CJK values are proposals anchored to the nearest verified composition task (HSK 4's ≥80 字 is the first HSK composition; TOPIK II Q53's 200–300자 is the first TOPIK essay), not to a published A1–C2 table. For Japanese, Arabic, Hindi and Thai there is no verified anchor, so the UI should say “suggested” and let the learner adjust, rather than presenting a number as official.

### 14.4 Count the right thing, and say which thing

- **Chinese:** count Han characters (grapheme clusters), label the metric **字**. Do not use `split(/\s+/)` — it returns 1 for a whole paragraph.
- **Japanese:** count characters (kana + kanji), label **字**; JLPT itself has no writing task, so do not cite JLPT for a target.
- **Korean:** count characters, label **자**, even though the text has spaces. A “words” counter will disagree with TOPIK.
- **Thai:** either count characters or use ICU dictionary segmentation; never a whitespace split. Label the choice, because the number is not comparable to a European word count.
- **English/French/German/Spanish/Italian/Russian:** whitespace tokens are acceptable, but document the policy for hyphens and numbers; no board defines it.

Unicode UAX #29 and ICU (cited in §1) are the right references for the implementation; the boards provide the numbers, not the algorithm.

### 14.5 Feed the target into feedback, but never enforce it by editing

The feedback prompt should receive the target range and unit so the model can say “this is shorter than a B2 task” without treating a practice draft as a failed exam. The model must not pad, truncate or rewrite the text to hit a count — Sema's rule 5 already forbids auto-applying rewrites, and length is no exception. A length indicator belongs in the editor's status area as a soft gauge (“184 / 220–260 words”), not as a blocking validation.

### 14.6 Keep cross-language statistics honest

Journal and stats should not aggregate “words written” across languages. A 300-字 HSK 6 essay and a 300-word DELE B2 essay are not the same quantity, and a Korean 600자 essay is not “600 words”. Store the unit with every count, and compare a learner only against the target for the same language, level and task type.

### 14.7 Avoid these traps

- **Do not derive lengths from CEFR.** The CEFR does not publish them, and the spread at a single level is 2–3×.
- **Do not treat “minimum” as “recommended”.** DELF's 250-word minimum and Goethe's ~150-word approximation are different instructions.
- **Do not carry the old HSK counts.** The 2026 syllabus replaced them; mixing old and new numbers will mislead learners.
- **Do not assume every exam has a count.** JLPT, TORFL, telc B1 and DALF C2 are counter-examples, and the current TOEFL email task is unpublished.

---

## Sources

Primary documents used, grouped by owner. All fetched 2026-11-25 unless marked archived.

**Exam boards**

- IELTS (British Council / IDP / Cambridge University Press & Assessment): [Academic Writing format](https://ielts.org/take-a-test/test-types/ielts-academic-test/ielts-academic-format-writing); [General Training Writing format](https://ielts.org/take-a-test/test-types/ielts-general-training-test/ielts-general-training-format-writing).
- ETS: [TOEFL iBT Writing Section](https://www.ets.org/toefl/test-takers/ibt/about/content/writing.html); [TOEFL iBT Writing Practice Questions, PDF](https://www.ets.org/pdfs/toefl/toefl-ibt-writing-practice-sets.pdf).
- Cambridge University Press & Assessment: [A2 Key](https://www.cambridgeenglish.org/exams-and-tests/key/exam-format/), [B1 Preliminary](https://www.cambridgeenglish.org/exams-and-tests/preliminary/exam-format/), [B2 First](https://www.cambridgeenglish.org/exams-and-tests/first/exam-format/), [C1 Advanced](https://www.cambridgeenglish.org/exams-and-tests/advanced/exam-format/), [C2 Proficiency](https://www.cambridgeenglish.org/exams-and-tests/proficiency/exam-format/).
- CTI / Center for Language Education and Cooperation: [HSK overview](https://www.chinesetest.cn/HSK); [HSK 3.0 syllabus, PDF](https://hsk.cn-bj.ufileos.com/3.0/%E6%96%B0%E7%89%88HSK%E8%80%83%E8%AF%95%E5%A4%A7%E7%BA%B21219.pdf); [official sample papers, ZIP](https://hsk-sample-1409982902.cos.ap-beijing.myqcloud.com/HSK3.0.zip).
- Japan Foundation: [JLPT FAQ](https://www.jlpt.jp/e/faq/index.html).
- NIIED / TOPIK: [exam introduction](https://www.topik.go.kr/HMENU0/HMENU00016.do); [item structure](https://www.topik.go.kr/HMENU0/HMENU00017.do).
- France Éducation international: [DELF A1](https://www.france-education-international.fr/diplome/delf-tout-public/niveau-a1), [A2](https://www.france-education-international.fr/diplome/delf-tout-public/niveau-a2), [B1](https://www.france-education-international.fr/diplome/delf-tout-public/niveau-b1), [B2](https://www.france-education-international.fr/diplome/delf-tout-public/niveau-b2); [DALF C1](https://www.france-education-international.fr/article/dalf-c1?langue=fr), [DALF C2](https://www.france-education-international.fr/article/dalf-c2?langue=fr).
- Goethe-Institut: [A1 Modellsatz](https://bfu.goethe.de/a1_sd1/schreiben.php); [A2 Modellsatz, PDF](https://www.goethe.de/pro/relaunch/prf/materialien/A2/A2_Modellsatz_Erwachsene.pdf); [B1 Modellsatz](https://bfu.goethe.de/b1_mod/schreiben.php); [B2 Modellsatz](https://bfu.goethe.de/b2_mod_2MX6/schreiben.php); [C1 Modellsatz](https://bfu.goethe.de/c1mod/); [C2 Modellsatz](https://bfu.goethe.de/c2_mod/schreiben.php).
- telc: [B1 exam page](https://www.telc.net/sprachpruefungen/deutsch/zertifikat-deutsch-telc-deutsch-b1/); mock-exam archives [B1](https://www.telc.net/fileadmin/user_upload/mock_exams/Deutsch/telc_deutsch_b1.zip), [B2](https://www.telc.net/fileadmin/user_upload/mock_exams/Deutsch/telc_deutsch_b2.zip), [C1](https://www.telc.net/fileadmin/user_upload/mock_exams/Deutsch/telc_deutsch_c1.zip).
- Instituto Cervantes (archived guide PDFs; live site under maintenance): [A1](https://web.archive.org/web/20250325044604id_/https://examenes.cervantes.es/sites/default/files/DELE_A1_v2020_Guia-de-examen_0.pdf), [A2](https://web.archive.org/web/20200926122258id_/https://examenes.cervantes.es/sites/default/files/DELE_A2_v2020_Guia_de_examen.pdf), [B1](https://web.archive.org/web/20200926115905id_/https://examenes.cervantes.es/sites/default/files/guia_examen_dele_b1_1.pdf), [B2](https://web.archive.org/web/20170727012528id_/https://examenes.cervantes.es/sites/default/files/guia_examen_dele_b2_0.pdf), [C1](https://web.archive.org/web/20241205063450id_/https://examenes.cervantes.es/sites/default/files/Guia_examen_DELE_C1_2024_0.pdf), [C2](https://web.archive.org/web/20241013173101id_/https://examenes.cervantes.es/sites/default/files/Guia_examen_dele_C2_2024_1.pdf).
- CVCL / Università per Stranieri di Perugia: [CELI exam overview](https://www.cvcl.it/pagine/esami-celi-generici); archived past papers [CELI 1](https://web.archive.org/web/2009id_/http://www.cvcl.it/resources/Documenti/CELI1_pastpapers.pdf), [CELI 2](https://web.archive.org/web/2009id_/http://www.cvcl.it/resources/Documenti/CELI2_pastpapers.pdf), [CELI 3](https://web.archive.org/web/2009id_/http://www.cvcl.it/resources/Documenti/CELI3_pastpapers.pdf), [CELI 4](https://web.archive.org/web/2009id_/http://www.cvcl.it/resources/Documenti/CELI4_pastpapers.pdf), [CELI 5](https://web.archive.org/web/2009id_/http://www.cvcl.it/resources/Documenti/CELI5_pastpapers.pdf).
- TORFL (Tomsk State University centre): [torfl.ru](https://torfl.ru/).
- FIPI: [ЕГЭ demo/spec/codifier index](https://fipi.ru/ege/demoversii-specifikacii-kodifikatory); [Russian 2027 materials, ZIP](https://doc.fipi.ru/ege/demoversii-specifikacii-kodifikatory/2027/ru_11_2027.zip).

**Standards bodies**

- Council of Europe: [CEFR levels](https://www.coe.int/en/web/common-european-framework-reference-languages/level-descriptions); [CEFR Companion Volume](https://rm.coe.int/common-european-framework-of-reference-for-languages-learning-teaching/16809ea0d4).
- Unicode Consortium: [UAX #29, Unicode Text Segmentation](https://www.unicode.org/reports/tr29/); [ICU Boundary Analysis](https://unicode-org.github.io/icu/userguide/boundaryanalysis/break-rules.html).

**Known limitations**

- DELE counts are from archived guide PDFs (editions noted in §8); the live Cervantes guide pages could not be fetched during site maintenance.
- The B1 and B2 DELE guides are 2014 editions; A1 and A2 are the 2019/2020 editions; C1 and C2 are 2024. Current editions should be re-checked when the Cervantes site returns.
- TOEFL is mid-transition: the numbers come from ETS's 2023-aligned practice set, while the current ETS page lists newer task types without counts.
- CELI figures are from archived past papers (pre-current format), not from a current syllabus.
- No verified Arabic or Hindi exam count was found; this is recorded as absent, not as zero.
- No board examined publishes a counting rule (tokenizer), so word counts are only comparable within the same board and language.
