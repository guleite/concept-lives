/* ==========================================================================
   CONFIGURAÇÃO — Concept Lives
   É o ÚNICO arquivo que precisa ser editado para colocar o site no ar.
   ========================================================================== */
window.CONCEPT_CONFIG = {
  /* 1) SUPABASE  (botão "Connect" no topo do projeto, no Supabase)
        Deixe em branco para rodar em MODO DEMONSTRAÇÃO (dados só no navegador). */
  supabaseUrl: "",       // Project URL, ex.: "https://abcdefghijk.supabase.co"
  supabaseAnonKey: "",   // Publishable key, ex.: "sb_publishable_..." (é pública, pode ficar no site)

  /* 2) Marca / textos gerais */
  marca: {
    nome: "Concept Agência Digital",
    site: "https://conceptagencia.com.br/",
    instagram: "https://www.instagram.com/conceptagenciadigital/",
    politicaPrivacidade: "https://conceptagencia.com.br/",
  },

  /* 3) Dados usados SOMENTE no modo demonstração.
        Com o Supabase ligado, a aula vem da tabela "lives" e os
        materiais da tabela "materiais". */
  demo: {
    live: {
      id: "demo-live",
      slug: "aula-demo",
      titulo: "Tráfego pago que vira venda: do clique ao cliente",
      descricao:
        "Uma aula prática sobre como planejar campanhas, ler métricas e transformar investimento em oportunidades de negócio.",
      professor: "Equipe Concept",
      youtube_id: "", // cole o ID ou link da live do YouTube para testar o player
      status: "ao_vivo", // "agendada" | "ao_vivo" | "encerrada"
      inicio_em: null,
      chat_aberto: true,
    },
    materiais: [
      { id: "m1", titulo: "Slides da aula", descricao: "Apresentação completa em PDF.", arquivo_url: "assets/img/logo-concept-amarela.png", tipo: "PDF", tamanho: "4,2 MB" },
      { id: "m2", titulo: "Planilha de planejamento de mídia", descricao: "Modelo pronto para calcular verba, CPL e ROAS.", arquivo_url: "assets/img/logo-concept-amarela.png", tipo: "XLSX", tamanho: "180 KB" },
      { id: "m3", titulo: "Checklist de campanha", descricao: "Os 25 pontos para revisar antes de publicar.", arquivo_url: "assets/img/logo-concept-amarela.png", tipo: "PDF", tamanho: "1,1 MB", liberado: false },
    ],
  },
};
