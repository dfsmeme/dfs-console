import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { describe, it } from 'node:test'
import { noreplyEmail, stageTree } from './export.ts'
import { matchesAny, parseRules } from './rules.ts'
import { emailHash, formatHit, type ScanOptions, scanPath, scanText, scanTree } from './scan.ts'

const PRIVATE_EMAIL = ['someone', 'private.test'].join('@')

const rules = parseRules(`
[exclude]
references/
**/.env
scripts/public/private-words.txt
[media]
desktop/resources/icon.png
docs/images/*.png
[placeholders]
user
me
`)

const options: ScanOptions = {
  rules,
  privateWords: ['secret_project', '真实项目'],
  privateEmailHashes: new Set([emailHash(PRIVATE_EMAIL)]),
}

const home = (name: string) => `/${['home', name, 'x'].join('/')}`

describe('规则', () => {
  it('分段读，注释和空行跳过；不认的段报错', () => {
    assert.deepEqual(rules.placeholders, ['user', 'me'])
    assert.throws(() => parseRules('[nope]\nx'), /没有这一段/)
    assert.throws(() => parseRules('x'), /不在任何一段里/)
  })

  it('目录、** 和 * 都按路径段匹配', () => {
    assert.ok(matchesAny('references/t3/a.ts', rules.exclude))
    assert.ok(!matchesAny('docs/references.md', rules.exclude))
    assert.ok(matchesAny('.env', rules.exclude))
    assert.ok(matchesAny('console/.env', rules.exclude))
    assert.ok(!matchesAny('console/.env.ts', rules.exclude))
    assert.ok(matchesAny('docs/images/a.png', rules.media))
    assert.ok(!matchesAny('docs/images/sub/a.png', rules.media))
  })
})

describe('扫描', () => {
  it('负责人用过的邮箱按哈希比，报出来的不带邮箱本身', () => {
    const hits = scanText('a.md', `作者 ${PRIVATE_EMAIL.toUpperCase()}\n别人 a@example.com`, options)
    assert.equal(hits.length, 1)
    assert.equal(hits[0].kind, 'email')
    assert.equal(hits[0].line, 1)
    assert.ok(!formatHit(hits[0]).includes(PRIVATE_EMAIL))
  })

  it('用户目录只放过占位的名字，别的目录里带 home 的不算', () => {
    assert.equal(scanText('a.ts', home('user'), options).length, 0)
    assert.equal(scanText('a.ts', `/data${home('bob')}`, options).length, 0)
    const hits = scanText('a.ts', `ok\n${home('bob')}\nfile://${home('bob')}`, options)
    assert.deepEqual(
      hits.map((hit) => [hit.kind, hit.line]),
      [
        ['home-path', 2],
        ['home-path', 3],
      ],
    )
    assert.equal(scanText('a.json', `/tmp/claude-1000/-${['home', 'bob'].join('-')}--work`, options).length, 1)
    assert.equal(scanText('a.json', '/tmp/claude-1000/-home-user--work', options).length, 0)
    assert.equal(scanText('a.ts', ['C:', 'Users', 'bob', 'x'].join('\\'), options).length, 1)
  })

  it('真实项目的名字不分大小写按子串比', () => {
    const hits = scanText('a.md', '在 001_SECRET_PROJECT 里\n一个真实项目', options)
    assert.deepEqual(
      hits.map((hit) => hit.line),
      [1, 2],
    )
    assert.ok(!formatHit(hits[0]).toLowerCase().includes('secret_project'))
  })

  it('密钥形状的长串报出来，测试里的短假值不报，也不打印值', () => {
    const fake = ['sk', 'ant', 'api03', 'A'.repeat(60)].join('-')
    const hits = scanText('a.ts', `const key = '${fake}'`, options)
    assert.equal(hits.length, 1)
    assert.equal(hits[0].kind, 'secret')
    assert.ok(!formatHit(hits[0]).includes(fake))
    assert.equal(scanText('a.ts', "const key = 'sk-ant-test-0123456789-secret'", options).length, 0)
    assert.equal(scanText('a.css', '*:not-first:mask-subtract mask-position-(--x)', options).length, 0)
    const github = `gh${'p'}_${'b'.repeat(36)}`
    assert.equal(scanText('a.ts', github, options)[0].kind, 'secret')
  })

  it('图片只放过清单里的，.env 不管内容都报', () => {
    assert.equal(scanPath('desktop/resources/icon.png', options).length, 0)
    assert.equal(scanPath('docs/images/console-dark.png', options).length, 0)
    assert.equal(scanPath('plugins/x/shot.jpg', options)[0].kind, 'media')
    assert.equal(scanPath('plugins/x/clip.MP4', options)[0].kind, 'media')
    assert.equal(scanPath('console/.env.local', options)[0].kind, 'env-file')
    assert.equal(scanPath('console/.env.example', options).length, 0)
    assert.equal(scanPath('docs/真实项目/a.md', options)[0].kind, 'private-word')
  })
})

function tempRepo() {
  const dir = mkdtempSync(join(tmpdir(), 'dfs-public-test-'))
  const git = (...args: string[]) =>
    execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], { cwd: dir })
  git('init', '-q', '-b', 'main')
  const write = (file: string, text: string) => {
    mkdirSync(dirname(join(dir, file)), { recursive: true })
    writeFileSync(join(dir, file), text)
  }
  return { dir, git, write, remove: () => rmSync(dir, { recursive: true, force: true }) }
}

describe('导出', () => {
  it('从提交里拷出来，去掉排除的，空目录也去掉；工作区没提交的不带', () => {
    const repo = tempRepo()
    try {
      repo.write('README.md', 'hi')
      repo.write('references/t3/a.ts', 'x')
      repo.write('scripts/public/private-words.txt', 'x')
      repo.write('console/.env', 'X=1')
      repo.git('add', '-Af')
      repo.git('commit', '-qm', 'a')
      repo.write('draft.md', '没提交')
      const { stage, removed } = stageTree(repo.dir, 'main', rules.exclude)
      try {
        assert.deepEqual(removed.sort(), ['console/.env', 'references/t3/a.ts', 'scripts/public/private-words.txt'])
        assert.deepEqual(scanTree(stage, options).files, ['README.md'])
        assert.ok(!existsSync(join(stage, 'references')))
      } finally {
        rmSync(stage, { recursive: true, force: true })
      }
    } finally {
      repo.remove()
    }
  })

  it('提交邮箱用 GitHub 的 noreply 地址', () => {
    assert.equal(noreplyEmail('{"id":42,"login":"octo"}'), '42+octo@users.noreply.github.com')
    assert.throws(() => noreplyEmail('{"login":"octo"}'), /id 和 login/)
  })
})
