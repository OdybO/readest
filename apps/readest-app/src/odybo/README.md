# odybo：语境查词（我们自己的改动）

> **只给我们自己用，一律不合并到官方 Readest（开发者 10-24 定）。** 这里所有功能（语境查词、预读、生词标注、句末的点、句子难度打分等）都只推到我们的 `fork`（`OdybO/readest`）的 `odybo` 分支；不推 `origin`（官方 `readest/readest`），不给官方提 PR（拉取请求，就是请官方把我们的代码收进去）。官方那边只拉更新过来。

我们加的功能都放在这个文件夹里。Readest 原来的代码只改了下面几处，每处都带 `[odybo]` 注释，合并上游时只要看这几处：

| 文件 | 改了什么 |
|---|---|
| `AGENTS.md`（`CLAUDE.md` 指向它） | 开头加一行 `[odybo]`：这是我们自用的分支，不推 `origin`、不给官方提 PR（10-24；AI 进这个仓库会先读这个文件） |
| `src/services/translators/custom/openaiCompatible.ts` | [odybo] 导出 createChatModel 并给 fields 空对象默认值，保留原有查词、预读和书籍介绍的单参数调用 |
| `src/services/dictionaries/registry.ts` | 「语境词典」（`builtin:context`）返回 `odyboContextProvider` |
| `src/services/dictionaries/contextDictionary.ts` | `buildSelectionContext` 开头调用 `rememberSelection(range)`，另外记一份整段上下文 |
| `src/app/reader/components/annotator/DictionaryResultsView.tsx` | 我们的卡片查询中也显示（边出边显示）、不折叠成 4 行：`isOdyboStreamingProvider(p)`。常驻的 Notebook 结果带 data-odybo-docked，单击和补标只避开临时浮窗及活动选区。 |
| `src/components/settings/CustomTranslatorEditor.tsx` | OpenAI 兼容翻译器使用 ModelControls。列表、手填、测试用草稿，保存沿用原翻译器。 |
| `apps/readest-app/.env.local`（不进 git，云编译时生成） | `NEXT_PUBLIC_SELF_HOSTED=true`，付费功能的开关全部打开 |
| `src-tauri/gen/android/app/build.gradle.kts` | `applicationId = "com.odybo.readest"`，和官方版能同时装 |
| `src/odybo/topDictionary.tsx` | 仅固定在顶部的词典加载。用 render.ts 的栏目标签排版，provider.ts 添加操作按钮后整理，切回侧面恢复原节点。760 CSS 像素起左右列独立滚动，小屏紧凑单列。上游调整 DictionaryResultsHeader、DictionaryResultsBody 或 Notebook 时，复测顶部和左右固定，测试脚本见第三章阅读实验的第19章-双标验收目录。 |
| `src/app/reader/components/notebook/Notebook.tsx`、`notebook/Header.tsx` | [odybo] 在现有图钉旁显示位置选择器，接入 `pinLayout.tsx`。复用 Notebook、DictionaryView、useDrag 和官方固定状态。宽窄屏分别保存布局到 odybo.notebook.wide / narrow，分界为 640 CSS 像素。升级检查 reader-content、books-grid、sidebar-container 和 notebook-container 的布局及安全区。 |
| `src/app/reader/components/annotator/Annotator.tsx`、`src/__tests__/components/annotator/AnnotatorLookupSurfaces.test.tsx` | [odybo] 允许窄屏词典底部面板使用官方 handlePinDictionary，维持 X-Ray 的入口限制，更新竖屏断言。 |
| `src/app/reader/components/annotator/Annotator.tsx` | 单词透镜点小字查词那条路（`handleWordLensDictionary`）：①调用 `markWordLensLookup(element, 是不是单击查词)`：点透镜小字查的记成 `lens`（只记来源，10-21 起也进生词本）；②除了 `element` 也收 `range`（单击查词、句末的点直接给选区）；③给了 `range` 时卡片标题用传进来的 `word`，不用 `range.toString()`（10-24：后者会带上透镜小字） |
| `src/app/reader/utils/iframeEventHandlers.ts` | ①单击处理里，透镜判断后面调用 `odyboTapWord(event, bookKey)`：开着「单击查词」、点在英文单词上（不在 Readest 高亮上），就发 `wordlens-dictionary`（带 `range`）去查；点空白处、链接、脚注照旧；②`handleTouchEv` 开头调用 `odyboTwoFingerTap`：开着「单击查词」时两指轻点呼出 / 收起工具栏 |
| `src/app/reader/components/FoliateViewer.tsx` | 章节一载入、透镜每次刷新完，调用 `markVocabInDoc(doc, 书名)` 在书里标出预读过的生词 |
| `src/app/reader/components/footerbar/NavigationBar.tsx`、`DesktopFooterBar.tsx` | 底部工具栏各加一个 `<OdyboToolbarButton>`（手机 / 平板一套，电脑一套） |
| `src/components/settings/SettingsDialog.tsx` | 设置窗口加一个「语境查词」标签（类型里加 `'Odybo'`、标签列表加一项、渲染 `OdyboSettingsPanel`、重置表加一项） |
| `src/services/commandRegistry.ts` | 设置标签的图标表加 `Odybo`（类型要求每个标签都有图标） |
| `.github/workflows/odybo-android.yml`（新文件） | 只编译 64 位 ARM 安卓版，手动触发；要仓库 Secrets：`ANDROID_KEY_ALIAS`、`ANDROID_KEY_PASSWORD`、`ANDROID_KEY_BASE64` |

## 文件

- `context-paragraph.js`：整段上下文算法。PDF 按文字层的位置重建行、栏、段落；EPUB 取所在块加前后块；总长不超过 2000 字。回归测试在 `D:\Tools\readest\CtxLookup\整段上下文\unit.mjs`。
- `selection.ts`：选中文字时记下整段上下文，查词时按选中的文字取回。
- `prompt.ts`：提示词，从电脑小工具 `D:\Tools\readest\CtxLookup\ctx_lookup.py` 的 `SYSTEM` 原样抽出来。【这里的意思】（10-23 开发者定）：以选中的词为主，写它在这句里的意思，不把旁边没选中的词并进来；和旁边连成搭配、或意思来自词组的，后面括号里写搭配（词组的再加一句用法、一个短例子），括号只帮理解。书里标注取意思时到「（」就截断（`marks.ts` 的 `meaningOf`），括号不会进标注。发请求时按这次要用的格式切开、只发用得上的说明（乙，开发者 10-24；`systemFor` / `kindOfSelection`）：句子预读、长句的一截、7 个词以上、3 个词以上并且句号问号叹号结尾发「查句子」那份（去掉单词格式、范围规则和【构词】的说明，约 2000 字）；一个单词、两到六个词照旧发整份（两到六个词是固定搭配、普通组合还是半截句子，程序分不清；一个单词切开后【时态】【词组短语】更容易讲到同一段别的句子上，真 AI 对比 30 次里 6 次、整份 1 次，开发者 10-24 定单词不切）。还是只有一份 `system.txt`，按栏目名切，栏目名对不上就发整份。真 AI 对比 `测试脚本\split_prompt_test.py`、`split_scope_test.py`、`split_sentence_test.py`。【原形】（10-23 开发者定）：只选中短语里的一个词、意思来自这个短语的，写整个短语（选 off 写 put off），生词本按短语归类；普通搭配里的词照常写这个词。另有我们写的 `CHUNK_RULE` / `buildChunkPrompt` / `isChunkOf`：选中的是长句里的一截（超过六个词、整句比它长）时，把「所在句子」一起发过去，附上 `CHUNK_RULE`（开发者 10-21 定的「问法 E」）：整句只用来帮 AI 理解，翻译和拆解只管选中的词；开头或结尾切断了词组时，在翻译下面另起一行写「补充：……」。小工具原来的写法（「请结合整句理解，只翻译这一截」）真 AI 实测会把没选中的部分也翻进去，所以改了。预读长句的一截也用它。卡片上「补充」那行小一号、浅色（`render.ts`）。
- 标出选中的那一处（开发者 10-24 定，电脑小工具同样做了）：发给 AI 的段落里用 ⟦ ⟧ 括出选中的那一处，附 `MARK_NOTE`；不管出现几次都括（同一段里重复的词，不括时真 AI 16 次错 9 次，括了全对）。生词预读合并问时「所在句子」也括，附 `VOCAB_MARK_NOTE`。`prompt.ts` 的 `markAt`（按选中位置括最近那一处）、`markNth`（括句里第几个）、`nthInSentence`（选中的是所在句里第几个）、`occKey`。记录按位置分开：句里第 2 个起记录键里词后面加「 #2」（`occKey`），记录带 `nth`（`history.ts`），第 1 个不加，老记录照旧认；书里标注按 nth 标第几个（`marks.ts`）；生词预读每一处单独算（`prefetch.ts` 的 `findVocabAll`，跳过的只有刚查的那一处）。真 AI 测试 `测试脚本\repeat_word_test.py`、`repeat_mark_test.py`、`mark_plain_ab.py`。
- `provider.ts`：顶替「语境词典」，用我们的提示词，答案边出边显示，同一个词同一段上下文查过就直接显示。
- `history.ts`：查过的答案存进本机 IndexedDB（库名 `odybo-ctx-lookup`），关掉 App 也在。同一本书 + 同一个选中的内容 + 同一句 + 句里同一个位置（10-24 起）算查过，直接显示并标「本机记录」。同一处再查一次：`createdAt` 刷新成这次的时间，`times` 加 1，`firstAt` 留第一次的时间（10-24 起记，以前的记录没有这两项 = 查过 1 次；用来以后看句子难度打分准不准，查几次的句子多半真难）。
- `prefetch.ts`：句子预读，照小工具的 rolling_prefetch：卡片底部勾「本书句子预读」（每本书单独记，默认关；10-23 前叫「本书自动预读」；下面单独一行显示进度，句子和生词分开数，比如「预读：句子 1/1 · 生词 2/2（往后已备 2 个），完成」；生词没到补货线时只显示「生词往后已备 4 个」）后，每次查完就从选中处往后预读 3 截（20 词以内整句一截，长句切成 8～20 词的几截，长句整句另外一份），同时最多 3 个请求，存进本机。选中的正好是预读过的一截或一句、或是某一截的一半以上，直接显示并标「预读」。不预读单个的词。
- `sentenceDifficulty.ts`（10-24）：句子难度打分，只看结构、不看生词（生词归生词预读管）。合了 Codex、agy 两份规则再补漏：长度（最多 +2）、从句个数和紧套、介词 + which、省略 that 的从句、主语长谓语晚、句首长铺垫、插入语劈开主干、倒装 / the more…the more / 强调句 / 长问句等特殊句式、熟词变味短语和短语动词（每个 +2，最多 +4，可关）、分词挂尾、绕的否定、介词一层套一层、远距离并列、几处被动、have had、下一句是 `By this I mean` 之类在接着解释它；平铺并列 -1；6 个词以内或像标题的给 0。`rollingPrefetch` 用它：「难句分数线」大于 0 时往后最多看 12 句，整句到分数线才预读，凑够「预读截数」截为止；分数和理由存进预读记录（`score`、`reasons`），以后好对照点开了哪些；卡片底部进度写「N 句简单，跳过」。验的脚本在 `D:\Tools\readest\CtxLookup\讨论-句子难度\run_score.mjs`。
- `settings.ts` / `SettingsPanel.tsx`：我们自己的设置页（设置窗口最后一个标签「语境查词」），存在本机 localStorage：预读截数（默认 3）、难句分数线（默认 4，0 = 不挑、往后挨着预读；10-24）、短句长度（默认 20 个词）、所有书句子预读（默认关）、生词预读（查过几次才预读，默认 1；最近几天，默认 30；往后备好几个，默认 5；剩几个就补，默认 2，不能大于往后备好几个减 1）、恢复默认；说明收在名字右边的 ⓘ 里点开看。预读同时查询数固定 3、不放进设置页。以后生词本的设置也放这里。
- `vocab.ts` / `VocabPage.tsx`：生词本（设置 → 语境查词 → 生词本 >），照小工具 vocab_list，从「自己查过的」记录算出来：只收回答里【原形】写了英文的（`isVocab`，10-23 起不再数个数：提示词让 AI 判断，单个词和固定搭配写原形，普通组合写「无」，半截句子和整句用长句格式没有原形；没有【原形】这一栏的老记录还按「6 个词以内」算），按【原形】跨书合并；分「一周内 / 一个月内 / 更早」三栏（按最近一次查询）；栏里可切换排序「次数 / 最新」（10-23，选的记在 localStorage `odybo.vocabSort`，默认次数）；每行原形、次数、最近一次的意思、最近查询时间（月-日 时:分），点开看各种写法和每一次的书、时间、原句（查的词粉色加粗）；删除要点两次，删掉后再查一次会回来（再查同一处会刷新查询时间）。
- 生词预读（在 `prefetch.ts`）：查完往后预读时（10-23 起和句子预读分开：开着底栏「生词预读」就做，不用开句子预读；只开句子预读时不问生词），从选中处往后找到本章末尾（10-23 起，原来只看往后那几截；`selection.ts` 选中时用 `context-paragraph.js` 的 `blocksAfter` 记下往后各块，PDF 没有就退回上下文里往后那几段），保持往后有「往后备好几个」`vocabPerRun`（默认 5）个生词已经有答案（预读过的、自己在那一句查过的都算；同一个词在不同句子里各算一个），只剩「剩几个就补」`vocabRefillAt`（默认 2）个或更少时才把缺的一次补满、不管在哪一段都合成一次请求（`prefetch.ts` 的 `vocabAhead`），没到就不问；查完词先把这次的记录存好再往后找（`provider.ts` 的 `kickPrefetch`），刚查的词这一轮就算生词；找的是生词本里查过至少 N 次（设置「查过几次才预读」`vocabMinCount`，默认 1，先定 2，平板上 2 次以上只有 9 个词，开发者 10-23 改 1；次数按不同的地方算，同一处再查不加；10-23 起，原来是「生词本前 20 个」）、最近 D 天（默认 30）查过的词，预读「这个词在这一句里」（「往后备好几个」设 0 = 不预读生词）；句子的请求里也提醒 AI 一定解释这些生词（照小工具 vocab_hint）。10-23 起改成短问（原来每个词单独发整份 system，花费和自己查一次差不多）：同一段里的生词合成一次请求，system 用短提示词 `VOCAB_PREFETCH_PROMPT`（`prompt.ts`，WebDAV `vocab_prefetch.txt`），用户消息 `buildVocabPrompt` 每个词附所在句和前后各一句（可以跨段），不发整段；AI 每个词回一行「编号. 词 | 音标 | 这里的意思 | 原形 | 构词」，编号和词都对上才存，改写成和查词一样的栏目（`vocabRowToAnswer`），记录带 `short: true`，卡片、书里标注、生词本照旧认。找生词时查过的写法先去掉标点（`day—simple` 原来被当成一个词找）。真 AI 测试：`D:\Tools\readest\测试脚本\vocab_short_test.py`（用户消息拼法和 `buildVocabPrompt` 一字不差）。点到这个词时直接显示，标「预读（生词）」；短答案（`prefetch.ts` 的 `isShortAnswer`：有【这里的意思】、没有【为什么】【整句翻译】，用上后记进「自己查过的」那份也一样认）下面有「完整解释」按钮，点了按自己选中查词那样用长提示词问一次（`provider.ts` 的 `askAI`），卡片换成完整的，记录也换成完整的，书里标注跟着换。预读的答案被用上时也记进「自己查过的」。
- 查词卡片开头一行（音标）右边「删除」（10-23）：所有查词都有，点两次才删；删这条记录和这一处用过的预读，拆掉书里这一处的标注，关卡片，再选会重新问 AI；删除记号（`history.ts` 的 `odybo.removedRecords`）跟着 `state.json` 同步，别的设备照着删、也不会再拉回来。
- 查词卡片底下（单词和短语）：「移出生词本」（再查会回来）、「忽略」（再查也不进生词本，生词本「已忽略」栏可恢复）；点透镜小字查的也直接进生词本（开发者 10-21：划词、点透镜都说明不认识），没有「加入生词本」按钮；最右边「生词本」直接打开生词本（`vocabLink.ts` 的 `openVocabBook`；`provider.ts` 会被打进服务端代码，不能直接引用 `SettingsPanel.tsx` 这类界面代码，否则安卓正式打包报错，网页开发版查不出来）。
- `marks.ts`：在书里标出生词：预读过的（同一本书、同一个词、同一句）和自己查过的单词、短语（点透镜查的也算；忽略了的、移出生词本的不标），照透镜的做法包成 `<ruby class="wl-gloss odybo-vocab">`，字上面显示这一句里的解释（【这里的意思】第一个分句，10 个字以内整个留，更长在 10 字内最后一个「、」处截）或一个点；单个词粉色，词组（两个词以上）蓝色，词组下面可以加一条蓝色虚线（底栏「词组下划虚线」开关，设置项 `phraseUnderline`，10-23）；标注不许中间换行（行尾的词组原来会从单词中间断开）；点和解释小字可以往下挪几像素（底栏「点的位置」，设置项 `markOffset`，默认 0，10-23：上一行词组的虚线和这一行的点会叠在两行之间）；同一个词透镜也标了就换成我们的。点一下走透镜那条路直接查。只用于 EPUB 这类能重排的书。查词卡片开着、或者正选着文字时不动书里的标注（包词会改动选中的那段文字，Readest 当成选区没了会把卡片关掉——10-21 开发者遇到的「卡片自己关」），等卡片关了、选区取消了再标（每 0.8 秒看一次）。重标时只改要变的（开发者 10-21：整章拆掉重标文字会跳一下）：算出这一章应该有哪些标注，和已有的按「在整章文字里的位置」比，一样的不动，只是字不同的原地改字（换标法时），不该有的拆掉，新的才包上。查词时取上下文会去掉这些标注小字。
  - **句末的点**（开发者 10-23 想法，10-24 做；`markSentenceDots`、`sentenceOfDot`）：预读过的整句末尾标一个绿点，长句里预读过的一截末尾标一个淡一点的小点（一截正好到句末就只标整句的）；点一下选中这一句（或这一截）打开查词卡片，直接显示预读的答案（一截的附整句原文和整句翻译），不发请求，不受「单击查词」开关管。点是 `<span class="odybo-sent" cfi-inert><i></i></span>`（10-25 起）：span 是空的、宽高都是 0，圆点 `<i>` 绝对定位浮在句号右上方，四周一圈透明边当感应区（大约一个字宽），不占位置，行高、字距、换行和没有点时一样；点里没有文字，不混进发给 AI 的文字。原来是 `<ruby><rt>●</rt></ruby>`，开发者 10-24 平板上看到整本书排版乱了：rt 把有点的那一行撑高约 10 像素，点还占约 9 像素宽。网页量过：换了以后段落高度和没有点时一样（429.8 像素）。位置和大小（`fitDot`，10-25；开发者平板上看到两端对齐时句号后空隙窄，点快贴上 Invariably 的 I）：圆点放在句末和下一个字之间空隙的正中，底边在基线上方 0.75em（比大写字母顶高，点比空隙宽时伸到句号和下一个字上方也碰不到字）；下一个字不在这一行就放句号右上方。大小固定：整句 0.34em、一截 0.26em（原来 0.4 / 0.28，开发者说偏大），乘设置「点的大小」（`sentenceDotSize`，50%～200%，底栏 − / + 每次 10%）。试过按空隙把点缩小：网页上 37 个点有 30 个被缩到最小 2.9 像素，大小不一，不用。每次标注都重算，换字号也跟着变。`data-odybo-start/end` 记这一句在整章文字里的位置，点的时候按它选中。不管生词预读开没开都标；底栏「句末的点」开关（设置项 `sentenceDots`，默认开）。网页实测（10-24）：两个点都标对了位置；点绿点卡片显示整句的预读答案、标「预读」，点淡点显示那一截的答案加整句；两次都没有发请求；关掉开关点全没了，打开又标回来；之后单击查 colossal，发出的段落括对了、没有混进「●」。点比较小，平板上好不好点要实测。
- `ToolbarButton.tsx`：底部工具栏的「语境查词」按钮，点开几个开关：显示透镜、生词预读（关掉 = 不预读生词、书里也不标）、生词标法（解释 / 点）、词组下划虚线、点的位置（− / + 每次 1 像素，-6 到 12）、句末的点（10-24，默认开）、点的大小（10-25，− / + 每次 10%，50% 到 200%）、单击查词（默认关；开着时两指轻点呼出菜单）、本书句子预读（只管句子，生词预读另外管）。每行的说明收在名字右边的 ⓘ 里，点开才显示（10-23，照设置页的写法）。
- `tapLookup.ts`：单击查词。开着时，轻点正文里的一个英文单词（按手指位置找到字，再向两边扩到整个词，并确认真的点在这个词上）就查它，算自己查的；点空白处、页边照旧翻页、呼出菜单；只查单个词，短语和句子还是长按拖选；PDF 这类固定排版的书不做。跳过两类词（当成点空白处，10-23）：生词本里忽略过的；常用词表 `commonWords.ts`（牛津英语语料库前 100 个词加变形和缩写，WebDAV `odybo/prompts/common_words.txt` 可改）里自己没查过的。查词卡片开着、或者选着文字时，轻点只是关掉它们，不查词（开发者 10-21）。点在 Readest 自己的高亮、下划线上（用 foliate overlayer 的 `hitTest` 判断，搜索结果的高亮不算）也让给 Readest，弹它的高亮菜单（10-23）；所以 `odyboTapWord(event, bookKey)` 要带 bookKey。句末的点（`marks.ts`）也从这里走，放在开关判断前面。单击查词和句末的点交给 `Annotator.tsx` 的 `word` 已经去掉了书上的小字，那里直接用它（`range.toString()` 会带上透镜小字）；`selection.ts` 记选区文字时也去掉 rt、rp（10-24：不然句子里有透镜标注的词时对不上，卡片认不出预读过）。
- `remotePrompts.ts`：提示词放在 WebDAV 上，改了不用重新编译。位置是 Readest 设置里 WebDAV「根目录」下的 `odybo/prompts/`（N1 上是 `X:\Private\ReadestSync\odybo\prompts\`，里面有 `说明.txt`）：`system.txt` 主提示词、`chunk.txt` 长句一截的要求、`vocab_hint.txt` 预读时的生词提醒（`{words}` 换成生词）、`vocab_prefetch.txt` 生词预读的短提示词。用 Readest 自己的 WebDAV 地址、账号和读文件函数；查词时在后台读，最多 10 分钟一次，读到的记在 localStorage `odybo.prompts`，连不上用上次的；某个文件没有就用 `prompt.ts` 里自带的；Readest 里没设 WebDAV 就全用自带的。设置页「提示词」一块显示现在用哪份，可以点「重新读取」。电脑小工具 `ctx_lookup.py` 读同一个文件夹（设置项 `prompt_dir`）。改了这些文件也要先用真 AI 跑（见下面「用真 AI 测」）。
- `dataSync.ts` / `changes.ts`：我们的数据同步备份到 WebDAV（10-21）。放在 WebDAV 根目录下 `odybo/data/<设备>/`（设备名 `android-xxxxxx` / `web-xxxxxx`，第一次用时随机生成，存在 localStorage `odybo.deviceId`）：`state.json`（移出 / 忽略的词带时间、我们的设置带时间）、`history-YYYY-MM.json`（这个月的查词记录）、`prefetch-YYYY-MM.json`（这个月的预读结果，设置里可以关）。每台设备只写自己的文件夹、读所有别人的；同一条（同一本书、同一个内容、同一句）按时间新的为准；移出 / 忽略也按时间，取消时记下取消的时间（`vocab.ts` 的 `odybo.vocabCleared`），所以「这台取消、那台以前设上」不会被翻回去；设置整份按改的时间。重装后设备名变了，旧文件夹当成别的设备读回来，就恢复了。什么时候：打开书、查词时最多 10 分钟拉一次；本机数据改了（`changes.ts` 通知），1 分钟后上传改过的月份；从 WebDAV 拉下来写进本机的不通知，不会又传回去；第一次同步把本机全部数据传一遍。别的设备的文件按「修改时间 + 大小」记着，没变就不再下载。设置页「同步到 WebDAV」：两个开关、上次同步结果、这台设备名，三个按钮（开发者 10-23 定，10-25 做）：
  - **合并**：就是上面的做法（原来叫「立即同步」），点一次就跑。
  - **拉取**（`overwriteNow('pull')`）：本机换成 WebDAV 上的——查词记录、预读（开着「也同步预读结果」时）、移出 / 忽略、删除记号、设置。几台设备的文件夹（包括自己的）都读，同一条新的为准，设置用最新那份 state.json 的。先把文件全部下载读通再清本机；WebDAV 上一条查词记录都没有就不动本机（「拉取失败：WebDAV 上没有查词记录，本机没动」）。
  - **推送**（`overwriteNow('push')`）：WebDAV 换成本机的——自己文件夹每个月份都重写，本机已经没有的月份删掉，别的设备的文件夹整个删掉（不删的话下次合并又把它们的旧记录拉回来）。
  - 三个按钮的说明收在按钮右边的 ⓘ 里，点开一行一条（10-25 开发者要的）。
  - 拉取、推送要点两次：第一次按钮变红、字换成「再点一次：…」，3 秒内再点才执行（`SettingsPanel.tsx` 的 `ConfirmButton`）。
  - 网页测过（10-25，本机假 WebDAV，没碰 N1）：放进平板记录的副本（170 条查词、317 条预读、22 个移出的词）加一个假的第二台设备（1 条），网页本机是空的；点一次拉取只变红、没动；点两次后本机 171 条查词、317 条预读、22 个移出的词，设置也换了。推送后假 WebDAV 上只剩网页这台的文件夹（171 / 317 / 22），另外两台的文件夹删了；自己文件夹里放一个本机没有的月份，再推送被删掉。把假 WebDAV 清空再拉取：提示没动，本机还是 171 / 317。
  - 网页版测试用本机假 WebDAV `测试脚本\webdav_test_server.py <文件夹> [端口]`（默认 127.0.0.1:8748，允许跨域，支持删除）；旧的 `测试脚本\fake_webdav.py` 不支持删除，测不了推送。
- `bookIntro.ts` / `BookIntroDialog.tsx`：「这本书的介绍」（读书之前了解这本书，10-21）。底部工具栏「语境查词」面板最上面的按钮打开。发给 AI 的只有书本信息：书名、作者、出版社、出版时间、分类、简介（前 800 字）、目录的章节标题（最多 40 条），不发正文；提示词 `prompt.ts` 的 `BOOK_INTRO_PROMPT`（WebDAV 上 `odybo/prompts/book_intro.txt` 有就用那份），回答八栏：一句话、作者、背景、讲什么、读了能得到什么、适合谁、英文难度、怎么读；不认识的书只写简介、目录里看得出来的，不照书名编。结果存在预读记录里（`kind: 'intro'`），跟着预读结果同步；再打开直接显示「本机记录」，可以「重新生成」。提示词用 N1 真 AI 测过 9 本书各两轮：`测试脚本\book_intro_test.py`（提示词原文 `book_intro_prompt.txt`，要和 `BOOK_INTRO_PROMPT` 一字不差）。
- `vocabLink.ts`：卡片上「生词本」按钮打开设置窗口、直接到生词本页。
- `twoFinger.ts`：开着「单击查词」时，两指轻点（两个手指放下、几乎不动、400 毫秒内抬起）呼出 / 收起工具栏，代替点屏幕中间；捏合缩放手指会动，不算。网页版只能用代码模拟触摸来测，真手感要在平板上试。

跳到别的章节后怎么回来：这是 Readest 自带的。点书里的链接跳走后，底部工具栏的进度面板（手机 / 平板点「Reading Progress」，电脑底栏直接有）里有「Go Back」箭头，回到跳之前的位置；脚注是弹窗显示，不跳走。
- `render.ts`：排版，照小工具（AI 偶尔在格式前面先自言自语一段，开头那行只从第一个「英 /」「美 /」开始显示，没有音标就整段不显示）：栏目名粉色、【这里的意思】大字、【整句翻译】浅蓝、词组等英文黄色；内容是「无」的栏目和【原形】不显示；最后附原句，选中的粉色加粗、词组短语加下划线。

## 怎么用

1. 设置 → Language → Custom Translators → Add Translator：选 OpenAI Compatible，填 N1 的地址、密钥、模型（`gemini-3.8-flash-high(low)`）。
2. 设置 → Language → Manage Dictionaries：打开 Context Dictionary（显示名是「语境查词」），拖到最上面。
3. 选中文字 → Dictionary。

## 开发、测试、编译（接手时照这里做）

### 仓库和分支

- 本机仓库 `D:\Project\Git Project\readest`，分支 `odybo`。远端 `fork` = 我们的 `OdybO/readest`（推这里），`origin` = 官方 `readest/readest`（只拉更新）。
- 仓库设了不转换换行符（`git config core.autocrlf false`），否则格式检查全报错。
- 规矩：我们的代码都放 `src/odybo/`；Readest 原来的代码只加最少的接入点，每处带 `[odybo]` 注释，并记进上面的改动点表。合并上游更新时只看这几处。
- 推送用 `git push --no-verify fork odybo`：推送前的检查会跑全套测试，本机缺云端才有的环境变量，词典相关测试原版也照样失败。所以推之前自己跑类型检查（见下）。只限这个仓库的 `odybo` 分支。
- pnpm 不在系统 PATH 里，在 `D:\Tools\pnpm`；跑命令前先 `export PATH="/d/Tools/pnpm:$PATH"`（Git Bash）。

### 类型检查

在 `apps/readest-app` 下：`NODE_OPTIONS=--max-old-space-size=8192 node_modules/.bin/tsc --noEmit`，没输出就是通过（不加内存参数会内存不够）。整段上下文算法另有回归测试：`node D:\Tools\readest\CtxLookup\整段上下文\unit.mjs`，最后一行「全部通过」。

### 网页版测试（大多数改动先在这里测，不用编译）

1. 开网页开发服务：运行 `D:\Tools\pnpm\readest_web.cmd`，打开 `http://localhost:3300`。改代码后会自动刷新。
2. 开探针（假 AI，不连外网、不用密钥）：`python -I D:\Tools\readest\测试脚本\ai_probe.py`，监听 `127.0.0.1:8747`。每个请求完整记进同目录的 `ai_probe.log`（看发出去的提示词、上下文对不对），回一段固定的按我们格式写的答案（【这里的意思】是「探针」，【原形】按选中的词猜）。它还把测试脚本目录里的文件放在 `http://127.0.0.1:8747/files/<文件名>`。
3. 网页版设置里加一个自定义翻译器（OpenAI Compatible）指向探针地址，词典里打开「语境查词」拖到最上面（同「怎么用」）。
4. 测试书 `D:\Tools\readest\测试脚本\vocab-test.epub`（书名 Word Form Test 2）：第一章 Vocab Prefetch Test 按步骤写了查哪些词测生词预读，第二章是各种词形（来自 `lemma_test.py epub` 生成的 `词形测试.epub`）。导入：在书库页用浏览器控制台从探针取文件，模拟拖进书库：
   ```js
   const blob = await (await fetch('http://127.0.0.1:8747/files/vocab-test.epub')).blob();
   const dt = new DataTransfer(); dt.items.add(new File([blob], 'vocab-test.epub', { type: 'application/epub+zip' }));
   for (const t of ['dragenter', 'dragover', 'drop']) document.body.dispatchEvent(new DragEvent(t, { bubbles: true, cancelable: true, dataTransfer: dt }));
   ```
   PDF 也能这样导入（暂时不测 PDF：能选中文字的 PDF 不如转成 EPUB 再读）。
5. 已知网页版的限制：
   - 要**从书库点开书**。直接刷新阅读页时 Readest 的章节载入事件有时收不到，透镜和我们的标注都不出来。
   - Readest 自带的单词透镜在网页版用不了（它的词表从 cdn.readest.com 下载，只允许 readest.com 的网页取）。测「点透镜小字」可以在控制台手工把一个词包成 `<ruby class="wl-gloss">词<rt>提示</rt></ruby>` 再点它。
   - 网页开发版不检查「服务端打包」的限制，安卓正式打包会：`provider.ts` 这类会被打进服务端的代码不能直接引用 React 界面代码（`.tsx` 组件、状态库），要用的话用 `import()` 用到时再加载（例：`vocabLink.ts`）。
   - 在控制台里：`window.__odyboDocs` 是打开着的章节文档 → 书名，可以用它查书里的标注（`ruby.odybo-vocab`）。本机记录在 IndexedDB `odybo-ctx-lookup`（`history` 自己查的、`prefetch` 预读的），设置在 localStorage `odybo.*`。

### 用真 AI 测（改了发给 AI 的内容必须做）

探针只回固定的假答案，只能确认「发出去的内容对不对」，看不出 AI 回答得好不好。改了提示词、提问的拼法（`prompt.ts`、`prefetch.ts` 里的 `userPrompt`），或者改了从回答里取东西的地方（`marks.ts` 的标注字、`vocab.ts` 的【原形】），**交给开发者测之前，自己先用 N1 真 AI 跑一遍**（开发者 10-21：「你自己都不知道有没有问题，让我测试」）。

- `D:\Tools\readest\测试脚本\real_ai_check.py`：照 Readest 代码里的写法拼请求发给 N1（密钥从 `config.json` 读，不打印）。分组：`cut` 选中长句的一截（含切断了词组的情况）、`hint` 预读整句带生词提醒、`label` 书里标注的字。改了 Readest 里的写法，这个脚本要跟着改。
- `chunk_test.py`（长句一截几种问法对比）、`lemma_test.py`（【原形】对不对）、`readest_prompt_test.py`（各种选法）也是真 AI。

### 编译安卓版

- 只编 64 位 ARM，在 GitHub 上编（`.github/workflows/odybo-android.yml`，手动触发，约 15 分钟）。gh 命令行在 `D:\Tools\gh\bin\gh.exe`（账号 OdybO）：
  - 触发：`gh workflow run odybo-android.yml -R OdybO/readest --ref odybo`
  - 等：`gh run watch <编号> -R OdybO/readest --exit-status`；失败看 `gh run view <编号> -R OdybO/readest --log-failed`
  - 下载：`gh run download <编号> -R OdybO/readest -D D:\Tools\readest\APK\<提交号>`，得到 `app-universal-release.apk`
- 签名：仓库 Secrets `ANDROID_KEY_ALIAS`、`ANDROID_KEY_PASSWORD`、`ANDROID_KEY_BASE64`，原件是 `D:\Tools\readest\签名\anx.jks`。别换钥匙，换了平板上要卸载重装、记录全丢。
- 放到 WebDAV（开发者 10-24 定）：拷到 N1 的 `\\192.168.2.2\hdd\Private\ReadestSync\odybo\apk\readest-odybo-<提交号>.apk`（WebDAV 根目录下 `odybo/apk/`，平板上用 WebDAV 下载安装）；核对两边文件指纹（哈希）一样后，删掉本机 `D:\Tools\readest\APK\<提交号>`。
- 或者拷到平板（联想 Y700，电脑上显示 LAVIE Tab 9QHD1）：`powershell -File D:\Tools\readest\测试脚本\copy_to_tablet.ps1 -File <apk> -NewName readest-odybo-<提交号>.apk`，放到 SD 卡的 Download 目录。平板上直接覆盖安装，设置和记录都在。
- 包名 `com.odybo.readest`，和官方版能同时装。

### 进度和讨论记录

开发记录与待办统一在 D:\Tools\readest，先读 README.md。旧记录在「历史归档」。

## 2026-12-17 · 语境查词与停靠

- lookupAI.ts 检查流事件、是否有正文及必要栏目。当前会话留最近五条脱敏错误。失败或取消不写入历史。provider.ts 给出来源、重查和选模型入口。render.ts 只改显示顺序，词义与整句翻译排在详细说明前，内容保持展开。
- ModelControls.tsx 的三个按钮分别消耗一次测试调用。连接测试用 Hello, world.，另两项用 bank，走实际提示词与解析。测试不落库。应用的翻译器设置和查词卡片共用同一模型配置。基础名可加 (low)，支持手填完整名。
- prefetch.ts 校验编号、词与必填项，模型失效后暂停相同配置的预读。命中短答案仍可按需获取「完整解释」，不自动追加调用。
- 回归见 src/__tests__/odybo.test.ts。平板另验同版本覆盖安装、右侧停靠来回切换、透镜、红点和句末点。

## 章节预读、查词优先与旧词卡

- 底栏「语境查词 → 章节预读」先在本机扫描，再由读者点开始。chapterRanges.ts 用 EPUB 目录与锚点划分范围，可从当前句开始或勾选多个条目。缺少可靠目录时可选当前正文文件。
- chapterJob.ts 管理同一阅读窗口内的任务。关面板后仍可翻页，阅读区通过 FooterBar.tsx 显示进度。暂停等待已发出的批次结束。重启后重新扫描可跳过已存结果。未实现操作系统级后台服务。
- chapter.ts 与 batchCards.ts 负责分组及回复校验。批量完整可同时处理一至三批，每批最多十处。中断时保留成功答案，继续时核对已有记录。pending.ts 协调滚动与整章的重合位置，history.ts 在事务内再次确认查词、预读和删除状态。lookupPriority.ts 让手动请求直接发出，期间暂缓新后台请求。服务端已接收的请求不会撤回。
- 生词本可筛选已导入的个人词库。relatedPhrase.ts 和 phraseLayer.ts 从已存的回答补充短语范围，区分固定部分和可替换部分。只读切换标记不增加查词次数。

## 统一词库与预读范围

- VocabPage 展示按词典原形合并的跨书词项，可按状态、类型、时间和词形查找。vocab.ts 读取原始筛选、带时间的掌握与删除标记和各书查词记录。筛选过的学习项通过词形索引匹配，纯查词历史仍遵守设置的次数与时间限制。预读和翻阅已标记卡片不应当作主动重查。
- screening.ts 接收 screening-v1.json 的增量。新一轮测试建议带 updatedAt（毫秒时间戳），可再次确认未变化的答案。旧格式保留未涉及词，按变化判断重测。同步前在本机保留最近一次合并前的筛选与状态备份，设备 state.json 携带累计判断及时间。查词记录仍在原库，合并不改写已有答案。
- ChapterPanel 选择范围后调用 chapter.ts 的 previewRange，和本地扫描共用文本边界。起止句可展开查看段落，当前阅读位置按阅读器报告的可视范围开头回溯到句首。高级选项保留按文件扫描，目录无法定位时直接提供此选项。
