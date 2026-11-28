// Run inside the temporary workspace, by tests/ci/workspace-consumer.test.ts. Prints, for each name, the identity that the
// installed @djodjonx/neosyringe-core gives to the variable of that name (its declared type), or to the token of that name
// when it is written `variable:Token`. One resolver reads them all, so a second copy of a package is seen as such.
// usage: node probe.mjs <projectDir> <file> <variable[:Token],...>
import path from 'node:path';
import ts from 'typescript';
import { TokenResolverService } from '@djodjonx/neosyringe-core/analyzer';
import { TSContext } from '@djodjonx/neosyringe-core/context';

const [project, file, names] = process.argv.slice(2);
const read = ts.readConfigFile(path.join(project, 'tsconfig.json'), ts.sys.readFile);
const parsed = ts.parseJsonConfigFileContent(read.config, ts.sys, project);
const program = ts.createProgram(parsed.fileNames, parsed.options);
TSContext.ts = ts;
TSContext.projectRoot = project;
const source = program.getSourceFile(file);
const checker = program.getTypeChecker();
const service = new TokenResolverService(checker);

function declaration(variable) {
  let found;
  const visit = (node) => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.name.text === variable) found = node;
    ts.forEachChild(node, visit);
  };
  if (source) visit(source);
  return found;
}

const results = [];
for (const entry of names.split(',')) {
  const [variable, token] = entry.split(':');
  const node = declaration(variable);
  try {
    const key = token
      ? service.resolveTokenId(node.initializer)
      : service.getTypeId(checker.getTypeFromTypeNode(node.type));
    results.push({ key, description: process.env.PROBE_DESCRIBE ? service.describeType(checker.getTypeFromTypeNode(node.type)) : undefined });
  } catch (error) {
    results.push({ code: error.code, message: error.message });
  }
}
console.log(JSON.stringify(results));
