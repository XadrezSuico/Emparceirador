// Transações do banco.
//
// Operações como emparceirar uma rodada gravam rodada, emparceiramentos e
// classificação em vários passos. Sem transação, uma falha no meio deixava o
// banco pela metade. Com withTransaction() tudo é gravado ou nada é gravado.
//
// O Sequelize só coloca uma consulta na transação se ela receber
// { transaction }. Para não ter de passar isso por todos os controllers, usamos
// o "CLS" do Sequelize: dentro de withTransaction(), toda consulta entra
// sozinha na transação ativa. O contexto vem do AsyncLocalStorage do Node, sem
// dependência extra.
const { AsyncLocalStorage } = require('async_hooks');
const Sequelize = require('sequelize');
const database = require('./db');

const storage = new AsyncLocalStorage();

// Interface mínima de "namespace" (a do cls-hooked) que o Sequelize 6 usa.
const namespace = {
  run(fn) {
    const parent = storage.getStore();
    const context = Object.create(parent || null);
    return storage.run(context, () => fn(context));
  },
  bind(fn) {
    const context = storage.getStore();
    if (!context) return fn;
    return (...args) => storage.run(context, () => fn(...args));
  },
  get(key) {
    const context = storage.getStore();
    return context ? context[key] : undefined;
  },
  set(key, value) {
    const context = storage.getStore();
    if (context) context[key] = value;
    return value;
  },
};

Sequelize.useCLS(namespace);

// Estado da operação mais externa: as ações adiadas para depois do commit.
const operation = new AsyncLocalStorage();

function inTransaction() {
  return operation.getStore() !== undefined;
}

// Executa action() depois que a transação atual for gravada, uma vez por chave.
// Fora de transação, executa na hora. Devolve true se adiou.
//
// Serve para a exportação do arquivo .xzs do evento: ela é disparada sem await
// em vários pontos; dentro de uma transação ela leria dados ainda não gravados
// e poderia usar a transação depois do commit.
function afterCommit(key, action) {
  const state = operation.getStore();
  if (!state) return false;
  if (!state.after.has(key)) state.after.set(key, action);
  return true;
}

class RollbackSignal extends Error {
  constructor(result) {
    super('rollback');
    this.result = result;
  }
}

// Executa fn() numa transação. Os controllers devolvem { ok, ... }: se fn
// devolver algo sem ok === 1, ou lançar exceção, nada do que fez é gravado.
// Pode ser aninhado: dentro de outra transação, apenas executa fn().
async function withTransaction(fn) {
  if (inTransaction()) return fn();

  const state = { after: new Map() };
  let result;
  try {
    result = await operation.run(state, () =>
      database.transaction(async () => {
        const value = await fn();
        if (!value || value.ok !== 1) throw new RollbackSignal(value);
        return value;
      })
    );
  } catch (error) {
    if (error instanceof RollbackSignal) return error.result;
    throw error;
  }

  for (const action of state.after.values()) {
    try {
      await action();
    } catch (error) {
      console.error(error);
    }
  }
  return result;
}

module.exports = { withTransaction, inTransaction, afterCommit };
