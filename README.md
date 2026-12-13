# icloud-mcp-login

Página estática de login e consentimento (OAuth 2.1 do Supabase) de um conector MCP pessoal.
Contém só a URL pública do projeto e a chave publicável, que são públicas por definição; nenhum segredo.

Segurança: CSP restrita, scripts com Subresource Integrity, sessão só em memória, recusa rodar dentro de frames,
e só libera o botão Permitir quando o retorno é o Claude (claude.ai/claude.com) ou um app local (loopback).
