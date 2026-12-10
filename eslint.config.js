// @ts-check
// Configuração do ESLint 9 (formato "flat"); substitui o antigo .eslintrc.json.
const tseslint = require('typescript-eslint');
const angular = require('angular-eslint');

module.exports = tseslint.config(
  {
    // app/ é o processo principal (Node), com testes próprios (node --test).
    ignores: ['app/**', 'dist/**', 'release/**', 'node_modules/**', 'coverage/**', '**/*.js', '**/*.cjs'],
  },
  {
    files: ['**/*.ts'],
    extends: [
      ...tseslint.configs.recommended,
      ...angular.configs.tsRecommended,
    ],
    processor: angular.processInlineTemplates,
    rules: {
      // Correção: continuam ativas, como no .eslintrc.json antigo.
      'eqeqeq': ['error', 'smart'],
      '@typescript-eslint/no-shadow': 'error',
      'no-var': 'error',
      'no-eval': 'error',
      'radix': 'error',
      'no-debugger': 'error',
      '@angular-eslint/component-selector': ['error', { type: 'element', prefix: 'app', style: 'kebab-case' }],
      '@angular-eslint/directive-selector': 'off',

      // Estilo e modernização que o projeto nunca seguiu (o código vem do modelo
      // angular-electron, usa snake_case, any nos dados do banco, NgModules e
      // injeção pelo construtor). Reescrever tudo só para o lint geraria um diff
      // enorme e arriscado.
      '@typescript-eslint/no-explicit-any': 'off',
      '@typescript-eslint/no-unused-vars': 'off',
      '@typescript-eslint/no-inferrable-types': 'off',
      '@typescript-eslint/no-empty-function': 'off',
      'prefer-const': 'off',
      '@angular-eslint/prefer-standalone': 'off',
      '@angular-eslint/prefer-inject': 'off',
      // A migração do Angular 22 manteve a detecção de mudanças 'Eager' de propósito:
      // o programa depende dela (dados que chegam do processo principal).
      '@angular-eslint/prefer-on-push-component-change-detection': 'off',
      '@angular-eslint/no-empty-lifecycle-method': 'off',
    },
  },
  {
    files: ['**/*.html'],
    extends: [...angular.configs.templateRecommended],
    rules: {},
  },
);
