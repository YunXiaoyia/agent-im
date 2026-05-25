async function main() {
  const command = process.argv[2] ?? 'run';

  throw new Error(`Coordinator V2 CLI command "${command}" is not implemented yet`);
}

void main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
