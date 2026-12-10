<!-- BEGIN:cinecode-agent-rules -->
Docs match your installed `cinecode` version. Find `<docs>`:
`node -p "require('path').dirname(require.resolve('cinecode/package.json'))+'/dist/docs'"`
Lookup (3 hops): 1) `<docs>/llms.txt` or `<docs>/index.md` -> 2) section/topic or `cinecode explain <CCxxxx>` -> 3) single leaf (`<=1500` tokens). Opt out: `agentRules: false`.
<!-- END:cinecode-agent-rules -->
