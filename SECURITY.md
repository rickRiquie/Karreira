# Política de segurança

O Karreira roda na sua máquina e lida com currículo, perfil e chaves de API. Levo relatos de segurança a sério.

## Versões com suporte

Só a branch `main` recebe correções de segurança.

## Como reportar uma vulnerabilidade

**Não abra uma issue pública.** Use o reporte privado do GitHub:

1. Abra a aba **Security** do repositório.
2. Clique em **Report a vulnerability**.
3. Descreva o problema, os passos para reproduzir e o impacto esperado.

Respondo em até 7 dias com uma primeira avaliação. Se o problema for confirmado, a correção sai o quanto antes e o relato é creditado a você no aviso de segurança, se quiser.

## Escopo

Entram no escopo, por exemplo:

- acesso ao painel local por outra origem ou pela rede sem o token (CSRF, DNS rebinding, bypass de `Host`/`Origin`);
- SSRF nas fontes de vagas ou no cadastro manual;
- execução de comando ou injeção de argumentos nas CLIs de IA;
- leitura ou escrita de arquivos fora de `data/` (path traversal em exportações ou no import de currículo);
- vazamento de chaves de API, currículo ou perfil.

Ficam fora: problemas que exigem acesso prévio à sua conta do sistema operacional, o modo remoto (`--allow-remote`) usado fora de uma rede confiável e limites de uso dos portais de vagas.
