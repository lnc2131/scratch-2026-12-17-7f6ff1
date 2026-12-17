// Run: cd supabase/functions && deno test tests/
import { assert, assertEquals } from 'jsr:@std/assert@1'
import {
  DEFAULT_LIST_TITLE, extractTagTokens, extractUrls, hasPinToken, isValidTagName, keywordTagIds, linesToTodoItems,
  matchListByKeyword, newItemId, normalizeTagName, parseCreateList, parseListAppend, parseListLines,
  stripTagTokensForDisplay, tagMatchKey, type TagLike, type TodoItem,
} from '../_shared/textrules.ts'

const shape = (items: TodoItem[]) => items.map(({ id: _id, ...rest }) => rest)

Deno.test('tag names: NFC, uppercase, letters/marks/numbers/_/- only', () => {
  assertEquals(normalizeTagName('groceries'), 'GROCERIES')
  assertEquals(normalizeTagName('#Work-Stuff_2!'), 'WORK-STUFF_2')
  assertEquals(normalizeTagName('café'), 'CAFÉ')
  assertEquals(normalizeTagName('café'), 'CAFÉ') // decomposed input → composed output
  assertEquals(normalizeTagName('café'), normalizeTagName('café'))
  assertEquals(normalizeTagName('straße'), 'STRASSE')
  assertEquals(normalizeTagName('日本 旅行'), '日本旅行')
  assertEquals(normalizeTagName('नमस्ते'), 'नमस्ते') // combining vowel signs are marks and stay
  assertEquals(normalizeTagName('🍕pizza'), 'PIZZA')
  assert(isValidTagName('ÜBER'))
  assert(isValidTagName('ÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄÄ')) // 20 characters, 40 bytes
  assert(!isValidTagName('ABCDEFGHIJKLMNOPQRSTU')) // 21
  assert(!isValidTagName('lower'))
  assert(!isValidTagName(''))
})

Deno.test('match keys ignore case and diacritics', () => {
  assertEquals(tagMatchKey('café'), 'CAFE')
  assertEquals(tagMatchKey('CAFÉ'), tagMatchKey('cafe'))
  assertEquals(tagMatchKey('Ñandú'), 'NANDU')
  assertEquals(tagMatchKey('Zürich'), 'ZURICH')
})

Deno.test('tag tokens: Unicode, order, de-duplication, not URLs or a#b', () => {
  assertEquals(extractTagTokens('call the vet tomorrow #home #Home'), ['HOME'])
  assertEquals(extractTagTokens('#ideas a podcast #work-stuff, later'), ['IDEAS', 'WORK-STUFF'])
  assertEquals(extractTagTokens('#café, #日本 and #über.'), ['CAFÉ', '日本', 'ÜBER'])
  assertEquals(extractTagTokens('email me at a#b.com'), [])
  assertEquals(extractTagTokens('see https://x.com/page#section and https://y.com/#/route'), [])
  assertEquals(extractTagTokens('it&#39;s fine'), [])
  assertEquals(extractTagTokens('(#paren) #a#b'), ['PAREN', 'A'])
  assertEquals(extractTagTokens('# not a tag, ## neither'), [])
})

Deno.test('#pin is a control word', () => {
  assert(hasPinToken('water the plants #PIN'))
  assert(hasPinToken('#pin'))
  assert(!hasPinToken('#pinned note'))
  assert(!hasPinToken('pin this'))
})

Deno.test('strip_tag_text display rule hides only the note’s tags and their keywords', () => {
  assertEquals(stripTagTokensForDisplay('call the vet #home #urgent', ['HOME']), 'call the vet #urgent')
  assertEquals(stripTagTokensForDisplay('#cafe  latte  notes', ['CAFÉ']), 'latte notes')
  assertEquals(stripTagTokensForDisplay('leg day #gym', ['FITNESS'], ['gym']), 'leg day')
  assertEquals(stripTagTokensForDisplay('line one #home\nline two', ['HOME']), 'line one\nline two')
  assertEquals(stripTagTokensForDisplay('nothing to hide #x', []), 'nothing to hide #x')
})

Deno.test('keyword auto-tagging: names and keywords, case/diacritics, parents', () => {
  const tags: TagLike[] = [
    { id: 'health', name: 'HEALTH', keywords: ['dentist'] },
    { id: 'fitness', name: 'FITNESS', keywords: ['gym', 'run'], parent_tag_id: 'health' },
    { id: 'money', name: 'MONEY', keywords: ['rent'] },
    { id: 'cafe', name: 'CAFÉ', keywords: [] },
  ]
  assertEquals(keywordTagIds('Dentist moved to Thursday', tags), ['health'])
  assertEquals(keywordTagIds('leg day at the GYM', tags), ['fitness', 'health']) // child applies parent
  assertEquals(keywordTagIds('parent teacher night', tags), []) // "rent" inside a word doesn't count
  assertEquals(keywordTagIds('meet at the cafe', tags), ['cafe']) // tag name, diacritic-insensitive
  assertEquals(keywordTagIds('#money due', tags), ['money'])
  // A parent loop can't hang it.
  const loop: TagLike[] = [{ id: 'a', name: 'A', parent_tag_id: 'b' }, { id: 'b', name: 'B', parent_tag_id: 'a' }]
  assertEquals(keywordTagIds('a', loop), ['a', 'b'])
})

Deno.test('list lines: bullets, numbers, checkboxes, indent, control chars', () => {
  const items = parseListLines([
    '- eggs',
    '* oat milk',
    '• bread',
    '2. coffee',
    '3) tea',
    '[ ] jam',
    '[x] butter',
    '- [X] salt',
    '☐ rice',
    '☑ beans',
    '✅ lentils',
    '✔️ flour',
    '  - sub item',
    '',
    '1.5 cups sugar',
    '-5 degrees',
    'tab\there',
  ].join('\n'))
  assertEquals(shape(items), [
    { text: 'eggs', checked: false },
    { text: 'oat milk', checked: false },
    { text: 'bread', checked: false },
    { text: 'coffee', checked: false },
    { text: 'tea', checked: false },
    { text: 'jam', checked: false },
    { text: 'butter', checked: true },
    { text: 'salt', checked: true },
    { text: 'rice', checked: false },
    { text: 'beans', checked: true },
    { text: 'lentils', checked: true },
    { text: 'flour', checked: true },
    { text: 'sub item', checked: false, indent: 1 },
    { text: '1.5 cups sugar', checked: false },
    { text: '-5 degrees', checked: false },
    { text: 'tab here', checked: false },
  ])
  assert(items.every((i) => typeof i.id === 'string' && i.id.length >= 8))
  assertEquals(new Set(items.map((i) => i.id)).size, items.length)
  assert(newItemId() !== newItemId())
})

Deno.test('list limits: 1000 items of 1000 characters', () => {
  const many = linesToTodoItems(Array.from({ length: 1200 }, (_, i) => `item ${i}`))
  assertEquals(many.length, 1000)
  const long = linesToTodoItems(['é'.repeat(1500)])
  assertEquals(Array.from(long[0].text).length, 1000)
})

Deno.test('#createlist: name, title default, items, pin', () => {
  const a = parseCreateList('#createlist #groceries\nEggs\nOat milk')!
  assertEquals(a.name, 'GROCERIES')
  assertEquals(a.title, DEFAULT_LIST_TITLE)
  assertEquals(a.title, 'To Do List')
  assertEquals(shape(a.items), [{ text: 'Eggs', checked: false }, { text: 'Oat milk', checked: false }])
  assertEquals(a.pin, false)

  const b = parseCreateList('#CreateList Japan packing #travel #pin\n- Passport\n- Rail pass')!
  assertEquals(b.name, 'TRAVEL')
  assertEquals(b.title, 'Japan packing')
  assertEquals(shape(b.items), [{ text: 'Passport', checked: false }, { text: 'Rail pass', checked: false }])
  assertEquals(b.pin, true)

  const c = parseCreateList('#createlist #café #home\nCroissant')!
  assertEquals(c.name, 'CAFÉ')
  assertEquals(c.otherTags, ['HOME'])

  assertEquals(parseCreateList('#createlist\nA\nB')!.name, null)
  assertEquals(parseCreateList('#groceries eggs'), null)
})

Deno.test('append by keyword: #name or a bare first word, then the items', () => {
  const a = parseListAppend('#groceries coffee')!
  assertEquals([a.key, a.hashed], ['GROCERIES', true])
  assertEquals(shape(a.items), [{ text: 'coffee', checked: false }])

  const b = parseListAppend('Groceries: bread\n- butter\n\njam')!
  assertEquals([b.key, b.hashed], ['GROCERIES', false])
  assertEquals(b.items.map((i) => i.text), ['bread', 'butter', 'jam'])

  assertEquals(parseListAppend('#café latte')!.key, 'CAFE')
  assertEquals(parseListAppend('#groceries\nmilk')!.items.map((i) => i.text), ['milk'])
  assertEquals(parseListAppend('#groceries'), null) // nothing to add
  assertEquals(parseListAppend('groceries'), null)
  assertEquals(parseListAppend('#pin buy stamps'), null) // control words never name a list
  assertEquals(parseListAppend('https://example.com'), null)
  assertEquals(parseListAppend('e.g. this'), null)
})

Deno.test('append finds the newest non-archived list with the keyword, or none', () => {
  const lists = [
    { id: 'old', sms_keywords: ['groceries'], sent_at: '2026-10-01T00:00:00Z', archived: false, content_type: 'todo' },
    { id: 'new', sms_keywords: ['Groceries'], sent_at: '2026-10-10T00:00:00Z', archived: false, content_type: 'todo' },
    { id: 'gone', sms_keywords: ['groceries'], sent_at: '2026-10-12T00:00:00Z', archived: true, content_type: 'todo' },
    { id: 'cafe', sms_keywords: ['café'], sent_at: '2026-10-05T00:00:00Z', archived: false, content_type: 'todo' },
  ]
  assertEquals(matchListByKeyword(lists, parseListAppend('#groceries coffee')!.key)?.id, 'new')
  assertEquals(matchListByKeyword(lists, parseListAppend('GROCERIES coffee')!.key)?.id, 'new')
  assertEquals(matchListByKeyword(lists, parseListAppend('#cafe latte')!.key)?.id, 'cafe')
  // No match: the caller saves a normal note tagged with the name.
  assertEquals(matchListByKeyword(lists, parseListAppend('#movies Dune')!.key), null)
  assertEquals(matchListByKeyword(lists, parseListAppend('call the vet')!.key), null)
})

Deno.test('urls: http(s) only, in order, trailing punctuation trimmed, no duplicates', () => {
  assertEquals(
    extractUrls('read https://en.wikipedia.org/wiki/Kyoto, then (http://example.com/x). Again: https://en.wikipedia.org/wiki/Kyoto!'),
    ['https://en.wikipedia.org/wiki/Kyoto', 'http://example.com/x'],
  )
  assertEquals(extractUrls('"https://a.io/q?x=1&y=2" and HTTPS://B.IO/'), ['https://a.io/q?x=1&y=2', 'HTTPS://B.IO/'])
  assertEquals(extractUrls('www.example.com and https:// alone'), [])
})
