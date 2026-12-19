import { PrismaClient, type Prisma } from '@prisma/client'
import bcrypt from 'bcryptjs'

const prisma = new PrismaClient()

// Seed idempotente: rodar de novo (segunda subida sem derrubar) não
// duplica contas, chamados nem respostas. Contas são upsert por e-mail
// com os mesmos dados; chamados de exemplo só são criados se ainda não
// existirem para o cliente, e um chamado já existente fica como está
// (status, triagem e respostas não são reescritos).
async function main() {
  const admin = await prisma.user.upsert({
    where: { email: 'admin@balcao.dev' },
    update: {
      name: 'Admin',
      passwordHash: await bcrypt.hash('Admin@123', 10),
      role: 'admin',
    },
    create: {
      name: 'Admin',
      email: 'admin@balcao.dev',
      passwordHash: await bcrypt.hash('Admin@123', 10),
      role: 'admin',
    },
  })

  const agent = await prisma.user.upsert({
    where: { email: 'agente@balcao.dev' },
    update: {
      name: 'Ana Atendente',
      passwordHash: await bcrypt.hash('Agente@123', 10),
      role: 'agent',
    },
    create: {
      name: 'Ana Atendente',
      email: 'agente@balcao.dev',
      passwordHash: await bcrypt.hash('Agente@123', 10),
      role: 'agent',
    },
  })

  const customer = await prisma.user.upsert({
    where: { email: 'cliente@balcao.dev' },
    update: {
      name: 'Carlos Cliente',
      passwordHash: await bcrypt.hash('Cliente@123', 10),
      role: 'customer',
    },
    create: {
      name: 'Carlos Cliente',
      email: 'cliente@balcao.dev',
      passwordHash: await bcrypt.hash('Cliente@123', 10),
      role: 'customer',
    },
  })

  // Chamado de exemplo só nasce se ainda não existir para o cliente;
  // o existente fica como está, sem duplicar respostas.
  async function criarExemploSeNaoExistir(
    data: Prisma.TicketUncheckedCreateInput,
  ): Promise<boolean> {
    const existente = await prisma.ticket.findFirst({
      where: { title: data.title, customerId: customer.id },
      select: { id: true },
    })
    if (existente) return false
    await prisma.ticket.create({ data })
    return true
  }

  let criados = 0
  if (
    await criarExemploSeNaoExistir({
      title: 'Não consigo emitir a segunda via do boleto',
      description: 'Quando clico em segunda via aparece uma tela em branco. Preciso pagar até sexta.',
      customerId: customer.id,
    })
  ) {
    criados += 1
  }
  if (
    await criarExemploSeNaoExistir({
      title: 'Erro ao salvar o perfil',
      description: 'Ao alterar o telefone no perfil aparece a mensagem "erro inesperado".',
      status: 'in_progress',
      category: 'technical',
      priority: 'medium',
      triageStatus: 'done',
      customerId: customer.id,
      assigneeId: agent.id,
      replies: {
        create: [{ authorId: agent.id, body: 'Oi, Carlos! Já estamos olhando o problema.' }],
      },
    })
  ) {
    criados += 1
  }
  if (
    await criarExemploSeNaoExistir({
      title: 'Dúvida sobre troca de senha',
      description: 'Qual o tamanho mínimo de senha que o sistema aceita?',
      status: 'resolved',
      category: 'account',
      priority: 'low',
      triageStatus: 'done',
      customerId: customer.id,
      assigneeId: agent.id,
      replies: {
        create: [
          { authorId: agent.id, body: 'A senha precisa ter pelo menos 8 caracteres.' },
          { authorId: customer.id, body: 'Obrigado!' },
        ],
      },
    })
  ) {
    criados += 1
  }

  console.log(
    `seed ok: ${admin.email}, ${agent.email}, ${customer.email}; ` +
      `chamados de exemplo: ${criados} criado(s), ${3 - criados} já existente(s)`,
  )
}

main()
  .catch((err) => {
    console.error(err)
    process.exit(1)
  })
  .finally(() => prisma.$disconnect())
