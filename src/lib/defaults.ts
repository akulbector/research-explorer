import type { Category } from "./types";

type Seed = Omit<Category, "position" | "enabled" | "openalexTopics"> & { openalexTopics?: string[] };

// arXiv query syntax: field:term with fields ti, abs, all, cat; AND, OR, ANDNOT; parentheses; quoted phrases.
// OpenAlex query: text matched against titles and abstracts; supports AND, OR, NOT and quoted phrases.
const seeds: Seed[] = [
  {
    id: "chess",
    name: "Chess engines and analysis",
    description: "Chess engines, search algorithms, neural network evaluation, and analysis of chess games and players.",
    keywords: ["chess", "engine", "alpha-beta", "mcts", "stockfish", "leela", "nnue", "elo", "endgame", "opening"],
    arxiv: "ti:chess OR abs:chess",
    openalex: "chess",
  },
  {
    id: "stats-ml",
    name: "Statistics and machine learning",
    description: "Work at the boundary of statistics and machine learning: statistical learning theory, inference for ML models, uncertainty.",
    keywords: ["statistical learning", "inference", "estimator", "consistency", "generalization", "uncertainty quantification", "conformal"],
    arxiv: "cat:stat.ML",
    openalex: '"statistical learning" OR "statistical machine learning" OR "conformal prediction"',
  },
  {
    id: "warehouse",
    name: "Warehouse management data",
    description: "Statistics and ML on warehouse management system data: order picking, slotting, inventory, labor and demand forecasting.",
    keywords: ["warehouse", "order picking", "slotting", "inventory", "fulfillment", "logistics", "demand forecasting"],
    arxiv:
      '(abs:warehouse OR abs:"order picking" OR abs:"inventory management" OR abs:"fulfillment center") AND (cat:cs.LG OR cat:stat.ML OR cat:stat.AP OR cat:math.OC OR cat:cs.AI)',
    openalex: 'warehouse AND ("machine learning" OR statistical OR forecasting OR "order picking")',
  },
  {
    id: "prob-ml",
    name: "Probabilistic machine learning",
    description: "Bayesian methods, Bayesian nonparametrics, variational inference, Gaussian processes, MCMC, probabilistic models.",
    keywords: ["bayesian", "nonparametric", "posterior", "variational inference", "gaussian process", "mcmc", "dirichlet process", "polya tree", "probabilistic"],
    arxiv:
      '(cat:stat.ML OR cat:cs.LG OR cat:stat.ME OR cat:stat.CO) AND (abs:bayesian OR abs:"variational inference" OR abs:"gaussian process" OR abs:nonparametric OR abs:MCMC)',
    openalex: '"Bayesian nonparametric" OR "variational inference" OR "Gaussian process" OR "probabilistic machine learning"',
  },
  {
    id: "neuro",
    name: "Computational neuroscience and neuroinformatics",
    description: "Models of neural computation, neural data analysis, neuroAI, and neuroinformatics tools.",
    keywords: ["neural", "neuron", "spiking", "cortex", "brain", "fmri", "eeg", "neural coding", "connectome", "neuroimaging"],
    arxiv: "cat:q-bio.NC",
    openalex: '"computational neuroscience" OR neuroinformatics OR "neural coding" OR "neural population"',
  },
  {
    id: "timeseries",
    name: "Time series",
    description: "Statistical and machine learning methods for time series: forecasting, state space models, change points, temporal dependence.",
    keywords: ["time series", "forecasting", "state space", "autoregressive", "change point", "temporal", "nonstationary"],
    arxiv: '(cat:stat.ML OR cat:cs.LG OR cat:stat.ME OR cat:econ.EM) AND (abs:"time series" OR abs:forecasting)',
    openalex: '"time series" AND (forecasting OR "machine learning" OR statistical)',
  },
  {
    id: "unsupervised",
    name: "Unsupervised learning",
    description: "Clustering, density estimation, representation learning, dimensionality reduction, latent variable models.",
    keywords: ["unsupervised", "clustering", "density estimation", "representation learning", "dimensionality reduction", "latent", "mixture model"],
    arxiv:
      '(cat:cs.LG OR cat:stat.ML) AND (abs:unsupervised OR abs:clustering OR abs:"density estimation" OR abs:"dimensionality reduction")',
    openalex: '"unsupervised learning" OR clustering OR "density estimation" OR "dimensionality reduction"',
  },
  {
    id: "causal",
    name: "Causal discovery",
    description: "Learning causal structure from data: causal graphs, structure learning, identifiability.",
    keywords: ["causal discovery", "causal graph", "structure learning", "dag", "identifiability", "interventions", "causal inference"],
    arxiv: 'abs:"causal discovery" OR abs:"causal structure learning" OR abs:"causal graph"',
    openalex: '"causal discovery" OR "causal structure learning" OR "causal graph"',
  },
  {
    id: "infotheory",
    name: "Information theory in statistics and ML",
    description: "Information-theoretic methods and bounds in statistics and machine learning: entropy, mutual information, MDL, rate-distortion.",
    keywords: ["information theory", "entropy", "mutual information", "kl divergence", "minimum description length", "rate distortion", "information bottleneck"],
    arxiv: "cat:cs.IT AND (cat:cs.LG OR cat:stat.ML OR cat:math.ST)",
    openalex: '"information theory" AND ("machine learning" OR statistics OR "statistical inference")',
  },
  {
    id: "sem",
    name: "Structural equation modelling",
    description: "Structural equation models, factor analysis, latent variable modelling, psychometrics.",
    keywords: ["structural equation", "sem", "factor analysis", "latent variable", "confirmatory factor", "measurement invariance", "psychometric"],
    arxiv: 'abs:"structural equation" OR abs:"factor analysis"',
    openalex: '"structural equation model" OR "structural equation modeling" OR "confirmatory factor analysis"',
  },
  {
    id: "genetics",
    name: "Genetics",
    description: "Genetics and genomics: heritability, population genetics, gene regulation, evolution.",
    keywords: ["genetic", "genome", "genomic", "heritability", "allele", "population genetics", "gene expression", "evolution"],
    arxiv: "cat:q-bio.GN OR cat:q-bio.PE",
    openalex: "genetics OR genomics OR heritability",
  },
  {
    id: "stat-genetics",
    name: "Statistical genetics and ML for genomics",
    description: "Statistical and ML methods for genetic data: GWAS, polygenic scores, fine-mapping, genomic prediction.",
    keywords: ["gwas", "polygenic", "fine-mapping", "genomic prediction", "heritability", "mendelian randomization", "single-cell"],
    arxiv:
      '(cat:q-bio.GN OR cat:q-bio.QM OR cat:q-bio.PE) AND (cat:stat.ML OR cat:stat.ME OR cat:stat.AP OR cat:cs.LG)',
    openalex: 'GWAS OR "polygenic score" OR "fine-mapping" OR "genomic prediction" OR "statistical genetics"',
  },
  {
    id: "metascience",
    name: "Meta-science",
    description: "Research on research: replication, reproducibility, publication bias, peer review, research practices.",
    keywords: ["replication", "reproducibility", "publication bias", "p-hacking", "preregistration", "peer review", "metascience", "open science"],
    arxiv: 'cat:cs.DL OR abs:metascience OR abs:"meta-science" OR abs:"replication crisis" OR abs:reproducibility',
    openalex: 'metascience OR "meta-research" OR "replication crisis" OR "publication bias" OR reproducibility',
  },
  {
    id: "lifting",
    name: "Lifting",
    description: "Resistance training, strength, hypertrophy, powerlifting, training volume and programming.",
    keywords: ["resistance training", "strength", "hypertrophy", "powerlifting", "1rm", "training volume", "muscle"],
    arxiv: null,
    openalex: '"resistance training" OR "strength training" OR powerlifting OR "muscle hypertrophy"',
  },
  {
    id: "exercise",
    name: "Exercise science",
    description: "Exercise physiology, endurance, performance, recovery, training adaptations.",
    keywords: ["exercise", "endurance", "vo2max", "physiology", "athletes", "performance", "recovery", "training"],
    arxiv: null,
    openalex: '"exercise physiology" OR "endurance training" OR "exercise performance" OR "training adaptations"',
  },
  {
    id: "nutrition",
    name: "Nutrition",
    description: "Diet, protein intake, energy balance, supplements, nutrition trials and meta-analyses.",
    keywords: ["nutrition", "diet", "protein intake", "dietary", "supplement", "energy balance", "metabolism"],
    arxiv: null,
    openalex: '"dietary protein" OR nutrition OR "dietary intake" OR supplementation',
  },
];

export const DEFAULT_CATEGORIES: Category[] = seeds.map((s, i) => ({
  ...s,
  openalexTopics: s.openalexTopics ?? [],
  enabled: true,
  position: i,
}));
