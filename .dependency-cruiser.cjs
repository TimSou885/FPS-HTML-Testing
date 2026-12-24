module.exports = {
  forbidden: [
    {
      name: 'no-circular',
      severity: 'error',
      from: {},
      to: { circular: true }
    },
    {
      name: 'contracts-independent',
      severity: 'error',
      from: { path: '^src/contracts/' },
      to: { path: '^src/', pathNot: '^src/contracts/' }
    },
    {
      name: 'core-boundary',
      severity: 'error',
      from: { path: '^src/core/' },
      to: { path: '^src/', pathNot: '^src/(core|contracts)/' }
    },
    {
      name: 'core-no-engine-package',
      severity: 'error',
      from: { path: '^src/core/' },
      to: { path: 'node_modules/(phaser|pixi\\.js|three)/' }
    },
    {
      name: 'gameplay-not-to-systems',
      severity: 'error',
      from: { path: '^src/core/gameplay/' },
      to: { path: '^src/core/systems/' }
    },
    {
      name: 'systems-not-to-gameplay',
      severity: 'error',
      from: { path: '^src/core/systems/' },
      to: { path: '^src/core/gameplay/' }
    },
    {
      name: 'adapters-use-contracts',
      severity: 'error',
      from: { path: '^src/(engine|platform|ui)/' },
      to: { path: '^src/', pathNot: ['^src/contracts/', '^src/$1/'] }
    }
  ],
  options: {
    tsPreCompilationDeps: true,
    tsConfig: { fileName: 'tsconfig.json' },
    doNotFollow: { path: 'node_modules' }
  }
};
