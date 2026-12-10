const { test } = require('node:test');
const assert = require('node:assert/strict');
const { surnameFirst, displayName } = require('../helpers/name.helper');

test('nome "Sobrenome, Nome" (FIDE/ABNT)', () => {
  assert.equal(surnameFirst('William Nascimento Oliveira'), 'Oliveira, William Nascimento');
  assert.equal(surnameFirst('William Nascimento'), 'Nascimento, William');
  assert.equal(surnameFirst('  william   nascimento  '), 'nascimento, william', 'espaços extras');
  assert.equal(surnameFirst('José Almeida Filho'), 'Almeida Filho, José');
  assert.equal(surnameFirst('Gilberto Milos Júnior'), 'Milos Júnior, Gilberto');
  assert.equal(surnameFirst('Carlos Neto'), 'Neto, Carlos', 'com duas palavras, Neto é o sobrenome');
  assert.equal(surnameFirst('João da Silva'), 'Silva, João da');
  assert.equal(surnameFirst('Oliveira, William'), 'Oliveira, William', 'já tem vírgula');
  assert.equal(surnameFirst('Pelé'), 'Pelé');
  assert.equal(surnameFirst(''), '');
  assert.equal(surnameFirst(null), '');
});

test('nome para mostrar: só muda se o torneio pede', () => {
  assert.equal(displayName('William Nascimento', { names_surname_first: true }), 'Nascimento, William');
  assert.equal(displayName('William Nascimento', { names_surname_first: false }), 'William Nascimento');
  assert.equal(displayName('William Nascimento', null), 'William Nascimento');
});
