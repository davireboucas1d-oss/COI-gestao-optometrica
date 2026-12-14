# Clareza — gestão optométrica

Aplicação web responsiva para cadastro e acompanhamento de pacientes, agenda com prevenção de conflitos, controle de retornos e mensagens pelo WhatsApp.

## Requisitos

- Node.js 18 ou superior
- Navegador atualizado

Não há dependências npm externas. Cada conta tem seus próprios pacientes, agenda, modelos e configurações em `data/workspaces/<conta>/clinic.json`. Em produção, use armazenamento persistente para que os dados sobrevivam a reinicializações.

## Executar no Visual Studio Code

1. Abra esta pasta no VS Code.
2. No terminal integrado, execute `npm start` (ou `node server.js`).
3. Abra `http://localhost:3000`.
4. Para personalizar nome e profissão, abra **Configurações** no menu lateral.

O `.env.example` usa a porta 3001 para evitar conflito com outras instâncias locais. O servidor escuta apenas no computador local. Os arquivos privados `.env` e `data/` não são servidos pelo site.

Em produção, o login usa um nome de usuário e senha por conta. `APP_USERNAME` (padrão `admin`) e `APP_PASSWORD` identificam a conta principal. Para habilitar a segunda conta, configure `SECOND_USER_USERNAME` e `SECOND_USER_PASSWORD` nas variáveis do serviço Render; a senha deve ter pelo menos 16 caracteres. As duas contas têm as mesmas permissões, mas bases separadas. A segunda começa vazia e não vê nem altera os registros da conta principal. Não compartilhe senhas pelo chat nem as salve no repositório.

Ao atualizar uma instalação que já tenha `DATA_DIR/clinic.json`, a primeira inicialização copia os dados existentes para o espaço da conta principal e mantém o arquivo original. A conta secundária inicia vazia. O arquivo local `data/clinic.json` do computador não é enviado automaticamente para o Render.

O servidor localiza o arquivo `.env` automaticamente. Para ativar a Meta, copie `.env.example` para `.env`, preencha localmente `WHATSAPP_ACCESS_TOKEN` e os nomes exatos dos modelos aprovados, e informe o ID de telefone da Meta na linha principal, em **Configurações**. Nunca envie tokens pelo chat. Reinicie o servidor depois de alterar as variáveis; o estado da integração é exibido no sistema após o acesso.

Em **Configurações**, você pode cadastrar até 10 linhas da clínica (a lista começa com `+55 77 988031344`). A linha marcada como principal será usada pela Cloud API quando tiver seu ID de telefone da Meta preenchido. O token de acesso permanece somente no `.env`. Sem esse ID, a seleção é apenas uma referência: o WhatsApp Web envia pela conta que já estiver conectada no dispositivo.

O mesmo menu salva o e-mail de contato da clínica e o mostra no perfil lateral. Esse campo é informativo; o envio de e-mails a pacientes exige configurar um provedor de e-mail e cadastrar os e-mails dos pacientes.

Em **Configurações > Backup dos dados**, baixe um arquivo antes de atualizar o serviço. No Render Free, os arquivos locais podem ser apagados em deploys ou reinícios; depois, restaure o backup na mesma conta. O aviso registra apenas que o download foi solicitado (não confirma que o arquivo foi salvo): confira a pasta Downloads. Ele é separado por conta e navegador e recomenda um novo backup após 7 dias. Os arquivos contêm dados pessoais e clínicos: mantenha-os privados.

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

Na tela **Mensagens**, a prévia usa dados fictícios até que um paciente elegível seja selecionado. O envio exige consentimento registrado. Lembretes ficam disponíveis para pacientes com consulta ativa; consultas canceladas ou marcadas como falta não recebem lembretes. Convites de retorno ficam disponíveis para pacientes cujo retorno esteja próximo ou vencido. Sem credenciais da Cloud API, o WhatsApp abre com o texto salvo para revisão e envio manual. Com a API configurada, o sistema envia diretamente o modelo aprovado na Meta para o tipo escolhido; a prévia local pode diferir do conteúdo aprovado, então mantenha os modelos sincronizados. A automação de lembretes roda a cada minuto e envia quando a consulta estiver a até 24 horas, somente se a integração estiver configurada e o paciente tiver consentido.

## Funcionalidades

- Cadastro/edição de pacientes, telefone com máscara, histórico de exames, dados optométricos, queixas, observações e consentimento para mensagens.
- Exclusão de pacientes e agendamentos com confirmação; ao excluir um paciente, seus prontuários e agendamentos vinculados também são removidos.
- Cadastro em duas abas: dados do paciente e prontuário optométrico detalhado, com acuidade, lensometria, motilidade, reflexos, exames oculares e prescrição. Exames detalhados ficam no histórico e podem ser revistos ou atualizados.
- Atalho para imprimir a planilha do prontuário optométrico com os dados do exame selecionado.
- Agenda diária e semanal, atendimentos de 15, 30 ou 40 minutos, horários em intervalos de 15 minutos e bloqueio de sobreposição; ações rápidas permitem confirmar ou registrar falta, que também é contabilizada no período, e a edição permite remarcar ou cancelar.
- Busca de pacientes sem distinção de acentos e com telefone pesquisável por dígitos, além de atalhos diretos para prontuário e novo agendamento.
- Retornos calculados a partir do prazo individual de 6 ou 12 meses, com destaque para os próximos 30 dias e exames vencidos.
- Modelos editáveis com `{nome}`, `{data_ultimo_exame}`, `{data_consulta}` e `{horario_consulta}`.
- Painel com agenda do dia, confirmações, disponibilidade e pacientes prioritários.
- Navegação rápida no celular, menu lateral com fechamento por toque fora/tecla Esc e atalhos para novo paciente e agendamento.
- Menu **Configurações** para alterar o nome da clínica, o nome profissional e a profissão diretamente no sistema.
- E-mail de contato validado e salvo nas configurações do perfil.
- Cadastro de até 10 números de WhatsApp da clínica, com escolha da linha principal e ID opcional do telefone na Meta.

## Preparar publicação privada no Render

O arquivo `render.yaml` configura um serviço Node privado por senha, com disco persistente de 1 GB. O plano Starter e o disco são pagos conforme os preços atuais do Render. A criação do serviço e eventuais cobranças precisam ser aprovadas na sua conta Render.

1. Conecte um repositório Git **privado** contendo esta aplicação ao Render e selecione o Blueprint `render.yaml`.
2. No painel do Render, defina `APP_USERNAME` (ou use `admin`) e `APP_PASSWORD` para a conta principal. Para a segunda pessoa, defina `SECOND_USER_USERNAME` e `SECOND_USER_PASSWORD`. Cada senha deve ter pelo menos 16 caracteres; os nomes de usuário precisam ser diferentes.
3. `SESSION_SECRET` é gerado pelo Blueprint. O serviço falhará ao iniciar se a senha principal, o segredo da sessão, o disco persistente ou apenas uma das variáveis da segunda conta estiver ausente. As sessões usam cookies `HttpOnly`, `Secure` e `SameSite=Strict`, com validade de 12 horas.
4. O serviço separa os arquivos de dados por conta em `DATA_DIR/workspaces/`. Na atualização, os dados antigos de `DATA_DIR/clinic.json` vão para a conta principal; a segunda conta começa sem registros.
5. Se usar WhatsApp Cloud API, configure as credenciais como variáveis secretas no Render; não as coloque no repositório.

Antes de enviar código ao GitHub, confirme que `.env` e `data/` permanecem fora do commit.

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

O login de produção protege o acesso básico e separa os dados das duas contas, mas não torna o sistema pronto para uso clínico nem comprova conformidade com a LGPD. O armazenamento continua sendo um arquivo JSON por conta; backups e restaurações são manuais, e não há autorização por função, trilha de auditoria ou recuperação de senha. Antes de registrar dados reais, faça uma revisão profissional de segurança e privacidade, defina retenção e backups testados e avalie controles adicionais apropriados à clínica. Mantenha tokens fora do código e do navegador.
"# COI-gestao-optometrica" 
