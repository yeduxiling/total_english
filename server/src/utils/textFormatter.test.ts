import test from 'node:test';
import assert from 'node:assert';
import { formatText } from './textFormatter.js';

test('Acceptance Criteria 1: Harry Potter sentence test', () => {
  const input =
    'They went into Gladrags Wizardwear to buy a present forDobby, where they had fun selecting all the most lurid socksthey could find, including a pair patterned with flashing goldand silver stars, and another that screamed loudly when theybecame too smelly.';
  const expected =
    'They went into Gladrags Wizardwear to buy a present for Dobby, where they had fun selecting all the most lurid socks they could find, including a pair patterned with flashing gold and silver stars, and another that screamed loudly when they became too smelly.';

  const result = formatText(input);

  assert.strictEqual(result.formatted, expected);
  assert.strictEqual(result.hasChanges, true);
  assert.ok(result.changeCount >= 4);

  // Check specific fixes
  assert.ok(result.formatted.includes('for Dobby'));
  assert.ok(result.formatted.includes('socks they'));
  assert.ok(result.formatted.includes('gold and'));
  assert.ok(result.formatted.includes('they became'));

  // Check non-broken words
  assert.ok(result.formatted.includes('Gladrags Wizardwear'));
  assert.ok(result.formatted.includes('including'));
  assert.ok(result.formatted.includes('another'));
  assert.ok(result.formatted.includes('patterned'));
  assert.ok(result.formatted.includes('lurid'));
  assert.ok(result.formatted.includes('smelly'));
});

test('Acceptance Criteria 1 (Preserve): Valid English words must NEVER be split', () => {
  const validWords = [
    'including',
    'another',
    'became',
    'into',
    'together',
    'understand',
    'sometimes',
    'without',
    'cannot',
    'within',
    'already',
    'always',
    'although',
    'football',
    'background',
    'deadline',
  ];

  for (const word of validWords) {
    const res = formatText(word);
    assert.strictEqual(res.formatted, word, `Expected "${word}" to NOT be split`);
  }
});

test('Acceptance Criteria 1 (Preserve): Capitalized proper nouns must NEVER be split', () => {
  const properNouns = [
    'Gladrags',
    'Wizardwear',
    'Dobby',
    'Harry',
    'Potter',
    'Gryffindor',
    'Hogwarts',
    'London',
  ];

  for (const noun of properNouns) {
    const res = formatText(noun);
    assert.strictEqual(res.formatted, noun, `Expected proper noun "${noun}" to NOT be split`);
  }
});

test('Acceptance Criteria 2: Newlines and hyphenation', () => {
  // Line-break hyphenation
  const h1 = formatText('The pat-\nterned socks were great.');
  assert.strictEqual(h1.formatted, 'The patterned socks were great.');

  // Windows line-break hyphenation
  const h2 = formatText('The pat-\r\nterned socks were great.');
  assert.strictEqual(h2.formatted, 'The patterned socks were great.');

  // Same-line hyphenation recovery
  const h3 = formatText('The pat- terned socks were great.');
  assert.strictEqual(h3.formatted, 'The patterned socks were great.');

  // Soft newline folding
  const n1 = formatText('socks\nthey were wearing');
  assert.strictEqual(n1.formatted, 'socks they were wearing');
});

test('Acceptance Criteria 3: Punctuation and special characters', () => {
  // Missing space after comma
  const c1 = formatText('word,where');
  assert.strictEqual(c1.formatted, 'word, where');

  // Period between sentences
  const d1 = formatText('This is the end.The next starts.');
  assert.strictEqual(d1.formatted, 'This is the end. The next starts.');

  // Numbers like 3.14 must NOT be touched
  const num = formatText('The value of PI is 3.14 in math.');
  assert.strictEqual(num.formatted, 'The value of PI is 3.14 in math.');

  // Quotation marks and parentheses
  const q1 = formatText('"hello"she said');
  assert.strictEqual(q1.formatted, '"hello" she said');

  const p1 = formatText('word(detail)');
  assert.strictEqual(p1.formatted, 'word (detail)');

  const p2 = formatText('(detail)word');
  assert.strictEqual(p2.formatted, '(detail) word');

  // Invisible characters: zero-width space within a word restored, nbsp converted to space
  const inv = formatText('dis\u200Bcov\uFEFFery and\u00A0learning');
  assert.strictEqual(inv.formatted, 'discovery and learning');

  // Full-width Chinese punctuation
  const cjk = formatText('这是一个句子，带有全角标点。还有冒号：以及括号（备注）！');
  assert.strictEqual(cjk.formatted, '这是一个句子, 带有全角标点. 还有冒号: 以及括号 (备注)!');
});

test('Acceptance Criteria 4: Performance must be < 50ms', () => {
  const text =
    'They went into Gladrags Wizardwear to buy a present forDobby, where they had fun selecting all the most lurid socksthey could find, including a pair patterned with flashing goldand silver stars, and another that screamed loudly when theybecame too smelly.';

  // Warm-up
  formatText(text);

  const start = performance.now();
  const iterations = 50;
  for (let i = 0; i < iterations; i++) {
    formatText(text);
  }
  const avgDuration = (performance.now() - start) / iterations;

  assert.ok(avgDuration < 50, `Expected avg duration < 50ms, got ${avgDuration}ms`);
});

test('Clean input returns hasChanges = false', () => {
  const clean = 'This is a clean sentence without any formatting errors.';
  const res = formatText(clean);
  assert.strictEqual(res.hasChanges, false);
  assert.strictEqual(res.changeCount, 0);
  assert.strictEqual(res.formatted, clean);
});

test('Acceptance Criteria: English contraction sticky word splitting', () => {
  // Screenshot sentence test
  const sentence = "I bet he wishes he hadn'tdone it now–bet he feels the difference now she's not thereto look after him.";
  const res = formatText(sentence);
  assert.ok(res.formatted.includes("hadn't done"), `Expected "hadn't done" in "${res.formatted}"`);
  assert.strictEqual(res.hasChanges, true);

  // Various negative contractions
  assert.strictEqual(formatText("didn'tdo").formatted, "didn't do");
  assert.strictEqual(formatText("can'twait").formatted, "can't wait");
  assert.strictEqual(formatText("won'tgo").formatted, "won't go");
  assert.strictEqual(formatText("shouldn'thave").formatted, "shouldn't have");
  assert.strictEqual(formatText("isn'tit").formatted, "isn't it");

  // Pronoun and auxiliary contractions ('s, 're, 've, 'd, 'll, 'm)
  assert.strictEqual(formatText("she'snot").formatted, "she's not");
  assert.strictEqual(formatText("they'rehere").formatted, "they're here");
  assert.strictEqual(formatText("I'vegot").formatted, "I've got");
  assert.strictEqual(formatText("they'vebeen").formatted, "they've been");
  assert.strictEqual(formatText("he'dlike").formatted, "he'd like");
  assert.strictEqual(formatText("we'llsee").formatted, "we'll see");
  assert.strictEqual(formatText("I'mready").formatted, "I'm ready");
  assert.strictEqual(formatText("who'sthat").formatted, "who's that");

  // Typographic curly apostrophes (’ and ‘)
  assert.strictEqual(formatText("hadn’tdone").formatted, "hadn't done");
  assert.strictEqual(formatText("she’snot").formatted, "she's not");
  assert.strictEqual(formatText("they’rehere").formatted, "they're here");
});

test('Acceptance Criteria (Preserve): Standalone contractions must NOT be altered or broken', () => {
  const normalContractions = [
    "she's",
    "hadn't",
    "didn't",
    "can't",
    "won't",
    "they're",
    "I've",
    "he'd",
    "we'll",
    "I'm",
    "who's",
  ];

  for (const item of normalContractions) {
    const res = formatText(item);
    assert.strictEqual(res.formatted, item, `Expected standalone "${item}" to remain unchanged`);
  }

  // Contraction in clean sentence
  const cleanSentence = "She's not here because she hadn't finished her work.";
  const resClean = formatText(cleanSentence);
  assert.strictEqual(resClean.formatted, cleanSentence);
  assert.strictEqual(resClean.hasChanges, false);

  // Curly apostrophe in standalone contraction normalized to standard apostrophe without adding spaces
  const curly = formatText("she’s happy");
  assert.strictEqual(curly.formatted, "she's happy");
});

test('Acceptance Criteria: Archaic compound prepositions splitting (thereto -> there to)', () => {
  // Screenshot sentence test: thereto must be split into there to
  const s1 = "I bet he wishes he hadn't done it now — bet he feels the difference now she's not thereto look after him.'";
  const r1 = formatText(s1);
  assert.ok(r1.formatted.includes("there to look after him"), `Expected "there to" in "${r1.formatted}"`);
  assert.strictEqual(r1.hasChanges, true);

  // Full screenshot test with both hadn'tdone and thereto
  const sFull = "I bet he wishes he hadn'tdone it now–bet he feels the difference now she's not thereto look after him.";
  const rFull = formatText(sFull);
  assert.ok(rFull.formatted.includes("hadn't done"), `Expected "hadn't done" in "${rFull.formatted}"`);
  assert.ok(rFull.formatted.includes("there to look after him"), `Expected "there to" in "${rFull.formatted}"`);

  // Other archaic compound prepositions
  assert.strictEqual(formatText("hereto").formatted, "here to");
  assert.strictEqual(formatText("whereto").formatted, "where to");
  assert.strictEqual(formatText("thereat").formatted, "there at");
  assert.strictEqual(formatText("therefor").formatted, "there for");
  assert.strictEqual(formatText("Thereto").formatted, "There to");

  // CRITICAL PRESERVE: "therefore" must NEVER be split!
  assert.strictEqual(formatText("therefore").formatted, "therefore");
  assert.strictEqual(formatText("I think, therefore I am.").formatted, "I think, therefore I am.");
});

test('Acceptance Criteria: Capitalized sticky words split while protecting coined proper nouns', () => {
  // User screenshot sentence
  const screenshotInput =
    'Harryamused himself for a while turning the taps on and off,particularly enjoying the effect of one whose jet bounced offthe surface of the water in large arc';
  const screenshotExpected =
    'Harry amused himself for a while turning the taps on and off, particularly enjoying the effect of one whose jet bounced off the surface of the water in large arc';
  const screenshotRes = formatText(screenshotInput);
  assert.strictEqual(screenshotRes.formatted, screenshotExpected);
  assert.strictEqual(screenshotRes.hasChanges, true);

  // Capitalized name + verb/aux and closed-class sentence starters
  assert.strictEqual(formatText('Harryamused').formatted, 'Harry amused');
  assert.strictEqual(formatText('Dobbywas').formatted, 'Dobby was');
  assert.strictEqual(formatText('Hermionesaid').formatted, 'Hermione said');
  assert.strictEqual(formatText('Harrylooking').formatted, 'Harry looking');
  assert.strictEqual(formatText('Theboy').formatted, 'The boy');
  assert.strictEqual(formatText('Hewas').formatted, 'He was');
  assert.strictEqual(formatText('Inthe').formatted, 'In the');
  assert.strictEqual(formatText('ofthe').formatted, 'of the');
  assert.strictEqual(formatText('inthe').formatted, 'in the');
  assert.strictEqual(formatText('Whenthey').formatted, 'When they');
  assert.strictEqual(formatText('Aftera').formatted, 'After a');

  // Coined proper nouns and surnames must remain intact
  const protectedNames = [
    'Gladrags',
    'Wizardwear',
    'Butterbeer',
    'Mudblood',
    'Lovegood',
    'Longbottom',
    'Winterfell',
    'Highgarden',
    'Byfield',
    'Byman',
    'Bywater',
    'Goodspeed',
    'Goldring',
    'Blackwing',
  ];
  for (const name of protectedNames) {
    assert.strictEqual(formatText(name).formatted, name, `Expected "${name}" to remain unsplit`);
  }
});

test('Acceptance Criteria: Invisible joiners/separators between words and singular/plural noun preservation', () => {
  const baseExpected =
    'Harry walked down the stairs as quietly as possible, though the faces in some of the portraits still turned curiously at the squeak of a floorboard, the rustle of his pyjamas.';

  // Plain sticky "thoughthe" & "thesqueak" + singular noun "floorboard" preserved
  assert.strictEqual(
    formatText(
      'Harry walked down the stairs as quietly as possible, thoughthe faces in some of the portraits still turned curiously at thesqueak of a floorboard, the rustle of his pyjamas.'
    ).formatted,
    baseExpected
  );

  // Word Joiner (\u2060), LRM (\u200E), Line Separator (\u2028), Object Replacement (\uFFFC) between words
  assert.strictEqual(
    formatText(
      'Harry walked down the stairs as quietly as possible, though\u2060the faces in some of the portraits still turned curiously at the\u2060squeak of a floorboard, the rustle of his pyjamas.'
    ).formatted,
    baseExpected
  );
  assert.strictEqual(formatText('though\u200Ethe').formatted, 'though the');
  assert.strictEqual(formatText('though\u2028the').formatted, 'though the');
  assert.strictEqual(formatText('the\uFFFCsqueak').formatted, 'the squeak');
});

test('Preserve regular past tense / past participle (-ed) and other inflected English words', () => {
  const pastParticiples = [
    'panted',
    'Panted',
    'gulped',
    'sneered',
    'stuttered',
    'flinched',
    'slouched',
    'prodded',
    'clattered',
    'creaked',
    'squeaked',
    'wailed',
    'sniggered',
    'snickered',
    'bellowed',
    'shrieked',
    'yelped',
    'whimpered',
    'slackened',
    'mimicked',
    'frolicked',
    'picnicked',
    'lurched',
    'swooped',
    'scampered',
    'plodded',
    'prowled',
    'spluttered',
    'sputtered',
    'hiccuped',
    'marvelled',
    'quarrelled',
    'ranted',
    'daunted',
    'flaunted',
    'sauntered',
    'meandered',
    'blundered',
    'jotted',
    'clotted',
    'flitted',
    'gritted',
    'howled',
    'furled',
    'leered',
    'lolled',
    'roiled',
    'foraged',
    'berated',
    'belied',
    'bemoaned',
    'snitched',
    'hexed',
    'jinxed',
    'outsmarted',
    'overreacted',
    'unbuttoned',
    'repainted',
  ];

  for (const word of pastParticiples) {
    const res = formatText(word);
    assert.strictEqual(res.formatted, word, `Expected past tense/participle "${word}" to remain unsplit`);
    assert.strictEqual(res.hasChanges, false, `Expected "${word}" to report hasChanges = false`);
  }

  const otherInflections = [
    'panting',
    'clenching',
    'clattering',
    'bellowing',
    'yelping',
    'frolicking',
    'lurching',
    'scampering',
    'spluttering',
    'marvelling',
    'prodding',
    'redder',
    'reddest',
    'madder',
    'maddest',
    'fatter',
    'fattest',
    'gulps',
    'sneers',
    'stutters',
    'flinches',
    'creaks',
    'squeaks',
    'clenches',
    'whimpers',
    'scampers',
    'splutters',
    'daunts',
    'disbelievingly',
    'breathlessly',
    'clumsiness',
  ];

  for (const word of otherInflections) {
    const res = formatText(word);
    assert.strictEqual(res.formatted, word, `Expected inflected word "${word}" to remain unsplit`);
    assert.strictEqual(res.hasChanges, false, `Expected "${word}" to report hasChanges = false`);
  }

  // Full sentence combining past participles with genuine sticky words
  const mixedInput =
    'He panted heavily and gulped forair as the wind howled offthe moor, while Malfoy sneered andthe door creaked.';
  const mixedExpected =
    'He panted heavily and gulped for air as the wind howled off the moor, while Malfoy sneered and the door creaked.';
  const mixedRes = formatText(mixedInput);
  assert.strictEqual(mixedRes.formatted, mixedExpected);
  assert.strictEqual(mixedRes.hasChanges, true);

  // Genuine sticky pairs ending in -ed / -s / -est must still split cleanly
  assert.strictEqual(formatText('thered').formatted, 'the red');
  assert.strictEqual(formatText('thebed').formatted, 'the bed');
  assert.strictEqual(formatText('inbed').formatted, 'in bed');
  assert.strictEqual(formatText('ofred').formatted, 'of red');
  assert.strictEqual(formatText('inred').formatted, 'in red');
  assert.strictEqual(formatText('tobed').formatted, 'to bed');
  assert.strictEqual(formatText('toled').formatted, 'to led');
  assert.strictEqual(formatText('wered').formatted, 'we red');
  assert.strictEqual(formatText('andred').formatted, 'and red');
  assert.strictEqual(formatText('thetest').formatted, 'the test');
  assert.strictEqual(formatText('shewas').formatted, 'she was');
});
