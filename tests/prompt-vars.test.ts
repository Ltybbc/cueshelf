import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  extractPromptVars,
  renderPromptTemplate,
} from '../shared/prompt-vars.js';

describe('prompt-vars', () => {
  it('extracts all four variable syntaxes in order and deduplicates by name', () => {
    const template = [
      'Topic: {{topic}}',
      'Tone: {{tone|formal|casual|concise}}',
      'Language: {{lang=Russian}}',
      'Topic again: {{topic=ignored-second-default}}',
      'Context: {{context:textarea}}',
      'Tone again: {{tone}}',
    ].join('\n');

    const vars = extractPromptVars(template);
    assert.deepEqual(vars, [
      { name: 'topic', kind: 'text', defaultValue: '' },
      {
        name: 'tone',
        kind: 'select',
        defaultValue: 'formal',
        options: ['formal', 'casual', 'concise'],
      },
      { name: 'lang', kind: 'text', defaultValue: 'Russian' },
      { name: 'context', kind: 'textarea', defaultValue: '' },
    ]);
  });

  it('renders template with provided values and falls back to defaults', () => {
    const template =
      'Write in {{lang=English}} ({{tone|neutral|friendly}}): {{body:textarea}}';

    const rendered = renderPromptTemplate(template, {
      body: 'Hello world',
    });

    assert.equal(rendered, 'Write in English (neutral): Hello world');
  });

  it('prevents double interpolation and handles $ replacement sequences safely', () => {
    const template = 'A={{a}}, B={{b}}';
    const rendered = renderPromptTemplate(template, {
      a: '{{b}} $& $1 $$',
      b: 'SAFE',
    });

    assert.equal(rendered, 'A={{b}} $& $1 $$, B=SAFE');
  });

  it('supports Cyrillic variable names and defaults containing colons or equals', () => {
    const template = 'URL={{ссылка=https://example.com/?a=1&b=2}}';
    const vars = extractPromptVars(template);
    assert.deepEqual(vars, [
      {
        name: 'ссылка',
        kind: 'text',
        defaultValue: 'https://example.com/?a=1&b=2',
      },
    ]);

    assert.equal(
      renderPromptTemplate(template),
      'URL=https://example.com/?a=1&b=2'
    );
  });

  it('leaves malformed placeholders literal and ignores prototype keys', () => {
    const template = 'Bad: {{}}, {{   }}, {{name|}}, {{toString}}, {{ok}}';
    const vars = extractPromptVars(template);
    assert.deepEqual(
      vars.map((v) => v.name),
      ['toString', 'ok']
    );

    const rendered = renderPromptTemplate(template, { ok: 'yes' });
    assert.equal(rendered, 'Bad: {{}}, {{   }}, {{name|}}, , yes');
  });
});
