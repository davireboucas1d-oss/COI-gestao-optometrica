# Clareza — gestão optométrica

Aplicação web responsiva para cadastro e acompanhamento de pacientes, agenda com prevenção de conflitos, controle de retornos e mensagens pelo WhatsApp.

## Requisitos

- Node.js 18 ou superior
- Navegador atualizado

Não há dependências npm externas. Os dados ficam em `data/clinic.json`, criado automaticamente na primeira execução.

## Executar no Visual Studio Code

1. Abra esta pasta no VS Code.
2. No terminal integrado, execute `npm start` (ou `node server.js`).
3. Abra `http://localhost:3000`.
4. Para personalizar nome e profissão, abra **Configurações** no menu lateral.

O `.env.example` usa a porta 3001 para evitar conflito com outras instâncias locais. O servidor escuta apenas no computador local. Os arquivos privados `.env` e `data/clinic.json` não são servidos pelo site.

O servidor localiza o arquivo `.env` automaticamente. Para ativar a Meta, copie `.env.example` para `.env`, preencha localmente `WHATSAPP_ACCESS_TOKEN` e os nomes exatos dos modelos aprovados, e informe o ID de telefone da Meta na linha principal, em **Configurações**. Nunca envie tokens pelo chat. Reinicie o servidor depois de alterar as variáveis; o estado da integração é exibido no sistema após o acesso.

Em **Configurações**, você pode cadastrar até 10 linhas da clínica (a lista começa com `+55 77 988031344`). A linha marcada como principal será usada pela Cloud API quando tiver seu ID de telefone da Meta preenchido. O token de acesso permanece somente no `.env`. Sem esse ID, a seleção é apenas uma referência: o WhatsApp Web envia pela conta que já estiver conectada no dispositivo.

O mesmo menu salva o e-mail de contato da clínica e o mostra no perfil lateral. Esse campo é informativo; o envio de e-mails a pacientes exige configurar um provedor de e-mail e cadastrar os e-mails dos pacientes.

## WhatsApp

Configure no `.env`:

- `WHATSAPP_ACCESS_TOKEN`: token de acesso da aplicação Meta.
- `WHATSAPP_PHONE_NUMBER_ID`: identificador do número remetente da Cloud API.
- `WHATSAPP_REMINDER_TEMPLATE`: nome do modelo aprovado para lembrete.
- `WHATSAPP_RETURN_TEMPLATE`: nome do modelo aprovado para convite de retorno.
- `WHATSAPP_TEMPLATE_LANGUAGE`: idioma aprovado no WhatsApp Manager (padrão `pt_BR`).

Os modelos da Meta precisam ser criados e aprovados antes do envio. Configure os parâmetros do corpo nesta ordem:

- Lembrete: `{{1}}` nome, `{{2}}` data da consulta, `{{3}}` horário.
- Retorno: `{{1}}` nome, `{{2}}` data do último exame.

Na tela **Mensagens**, a prévia usa dados fictícios até que um paciente elegível seja selecionado. O envio exige consentimento registrado. Lembretes ficam disponíveis para pacientes com consulta ativa; convites de retorno, para pacientes cujo retorno esteja próximo ou vencido. Sem credenciais da Cloud API, o WhatsApp abre com o texto salvo para revisão e envio manual. Com a API configurada, o sistema envia diretamente o modelo aprovado na Meta para o tipo escolhido; a prévia local pode diferir do conteúdo aprovado, então mantenha os modelos sincronizados. A automação de lembretes roda a cada minuto e envia quando a consulta estiver a até 24 horas, somente se a integração estiver configurada e o paciente tiver consentido.

## Funcionalidades

- Cadastro/edição de pacientes, telefone com máscara, histórico de exames, dados optométricos, queixas, observações e consentimento para mensagens.
- Exclusão de pacientes e agendamentos com confirmação; ao excluir um paciente, seus prontuários e agendamentos vinculados também são removidos.
- Cadastro em duas abas: dados do paciente e prontuário optométrico detalhado, com acuidade, lensometria, motilidade, reflexos, exames oculares e prescrição. Exames detalhados ficam no histórico e podem ser revistos ou atualizados.
- Agenda diária e semanal, atendimentos de 15, 30 ou 40 minutos, horários em intervalos de 15 minutos e bloqueio de sobreposição; o status permite confirmar ou cancelar, e a edição permite remarcar.
- Retornos calculados a partir do prazo individual de 6 ou 12 meses, com destaque para os próximos 30 dias e exames vencidos.
- Modelos editáveis com `{nome}`, `{data_ultimo_exame}`, `{data_consulta}` e `{horario_consulta}`.
- Painel com agenda do dia, confirmações, disponibilidade e pacientes prioritários.
- Menu **Configurações** para alterar o nome da clínica, o nome profissional e a profissão diretamente no sistema.
- E-mail de contato validado e salvo nas configurações do perfil.
- Cadastro de até 10 números de WhatsApp da clínica, com escolha da linha principal e ID opcional do telefone na Meta.

## Preparar publicação privada no Render

O arquivo `render.yaml` configura um serviço Node privado por senha, com disco persistente de 1 GB. O plano Starter e o disco são pagos conforme os preços atuais do Render. A criação do serviço e eventuais cobranças precisam ser aprovadas na sua conta Render.

1. Conecte um repositório Git **privado** contendo esta aplicação ao Render e selecione o Blueprint `render.yaml`.
2. Antes de liberar o serviço, defina `APP_PASSWORD` no painel do Render com uma senha aleatória de pelo menos 16 caracteres. `SESSION_SECRET` é gerado pelo Blueprint. Não use a mesma senha de outros serviços.
3. O serviço falhará ao iniciar se `APP_PASSWORD`, `SESSION_SECRET` ou o disco persistente estiverem ausentes. A sessão usa cookie `HttpOnly`, `Secure` e `SameSite=Strict`, com validade de 12 horas.
4. A primeira inicialização em produção cria um cadastro vazio no disco do Render. Os dados locais em `data/clinic.json` não são copiados nem alterados.
5. Se usar WhatsApp Cloud API, configure as credenciais como variáveis secretas no Render; não as coloque no repositório.

Este workspace ainda não está conectado a um repositório remoto. Antes de enviar código ao GitHub, confirme que `.env` e `data/clinic.json` permanecem fora do commit.

## API local

- `GET /api/health` — verificação básica de disponibilidade do servidor.
- `GET /api/auth/session`, `POST /api/auth/login` e `POST /api/auth/logout` — sessão de acesso; login obrigatório em produção.
- `GET /api/state` — pacientes, atendimentos e modelos.
- `PUT /api/settings` — atualização do perfil e das informações da clínica.
- `POST /api/patients`, `PUT /api/patients/:id`, `DELETE /api/patients/:id` — cadastro, edição e exclusão de pacientes (inclui prontuário e agendamentos vinculados).
- `POST /api/appointments`, `PUT /api/appointments/:id`, `DELETE /api/appointments/:id` — criação, edição e exclusão de agendamentos.
- `POST /api/messages/return/:patientId` — convite de retorno.
- `POST /api/messages/reminder/:appointmentId` — lembrete manual.
- `PUT /api/templates/:id` — edição de modelos.

## Importante antes de usar em produção

O login de produção protege o acesso básico, mas não torna o sistema pronto para uso clínico nem comprova conformidade com a LGPD. O armazenamento continua sendo um único arquivo JSON e não há contas individuais, autorização por função, trilha de auditoria, recuperação de senha ou rotina de backup/restauração. Antes de registrar dados reais, faça uma revisão profissional de segurança e privacidade, defina retenção e backups testados e avalie controles adicionais apropriados à clínica. Não migre dados reais sem essa revisão. Mantenha tokens fora do código e do navegador.
"# COI-gestao-optometrica" 
