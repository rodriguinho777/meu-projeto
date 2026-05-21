const express = require('express');
const { engine } = require('express-handlebars');
const session = require('express-session');
const mysql = require('mysql2/promise'); // Importa o driver MySQL com suporte a Promises

const app = express();

// Configuração do View Engine Handlebars
app.engine('hbs', engine({ extname: '.hbs', defaultLayout: 'main' }));
app.set('view engine', 'hbs');

// Middlewares obrigatórios para processar formulários e sessões
app.use(express.urlencoded({ extended: true }));
app.use(session({ secret: 'saep-secret-key', resave: false, saveUninitialized: true }));

// Configuração da Pool de Conexões com o Banco de Dados (conforme o Script SQL criado)
const db = mysql.createPool({
    host: 'localhost',
    user: 'root',       // Insira o usuário do seu ambiente (padrão: root)
    password: 'cimatec',       // Insira a senha do seu ambiente MySQL
    database: 'saep_db',// Nome do banco criado no script SQL
    waitForConnections: true,
    connectionLimit: 10,
    queueLimit: 0
});

// Algoritmo de Ordenação Bubble Sort (Item 7.1.1 - Requisito obrigatório do SAEP)
// Executado no backend antes de enviar a lista renderizada para a view
function bubbleSortProdutos(arr) {
    let n = arr.length;
    let swapped;
    do {
        swapped = false;
        for (let i = 0; i < n - 1; i++) {
            if (arr[i].nome.toLowerCase() > arr[i + 1].nome.toLowerCase()) {
                let temp = arr[i];
                arr[i] = arr[i + 1];
                arr[i + 1] = temp;
                swapped = true;
            }
        }
        n--;
    } while (swapped);
    return arr;
}

// Middleware de Proteção de Rotas (Verifica se o operador está logado)
function verificarAutenticacao(req, res, next) {
    if (req.session.user) return next();
    res.redirect('/');
}

// -------------------------------------------------------------
// ROTAS DO MÓDULO DE AUTENTICAÇÃO (RF01)
// -------------------------------------------------------------
app.get('/', (req, res) => res.render('login'));

app.post('/login', async (req, res) => {
    const { username, password } = req.body;
    try {
        // Consulta segura utilizando Prepared Statements contra SQL Injection
        const [rows] = await db.execute(
            'SELECT * FROM USUARIO WHERE login = ? AND senha = ?', 
            [username, password]
        );

        if (rows.length > 0) {
            req.session.user = rows[0].nome; // Armazena o nome real do usuário na sessão
            res.redirect('/dashboard');
        } else {
            res.render('login', { error: 'Usuário ou senha inválidos no banco de dados.' });
        }
    } catch (err) {
        console.error(err);
        res.render('login', { error: 'Erro crítico de conexão com o banco de dados.' });
    }
});

app.get('/logout', (req, res) => {
    req.session.destroy();
    res.redirect('/');
});

// Dashboard / Menu Principal
app.get('/dashboard', verificarAutenticacao, (req, res) => {
    res.render('dashboard', { usuarioLogado: req.session.user });
});

// -------------------------------------------------------------
// ROTAS DO MÓDULO DE CADASTRO DE PRODUTOS (RF02, RF03)
// -------------------------------------------------------------
app.get('/produtos', verificarAutenticacao, async (req, res) => {
    try {
        const [rows] = await db.execute('SELECT id_produto AS id, nome, marca, modelo, material_cabo AS cabo, tamanho, peso, tensao_eletrica AS tensao, estoque_minimo AS minimo FROM PRODUTO');
        res.render('cadastro', { listaProdutos: rows });
    } catch (err) {
        res.render('cadastro', { error: 'Erro ao buscar produtos do banco.' });
    }
});

app.post('/produtos/novo', verificarAutenticacao, async (req, res) => {
    const { nome, marca, modelo, cabo, tamanho, tensao, minimo } = req.body;
    try {
        await db.execute(
            'INSERT INTO PRODUTO (nome, marca, modelo, material_cabo, tamanho, tensao_eletrica, estoque_minimo, qtd_atual) VALUES (?, ?, ?, ?, ?, ?, ?, 0)',
            [nome, marca, modelo, cabo, tamanho, tensao, parseInt(minimo)]
        );
        res.redirect('/produtos');
    } catch (err) {
        res.redirect('/produtos');
    }
});

app.get('/produtos/editar/:id', verificarAutenticacao, async (req, res) => {
    try {
        const [produtosRows] = await db.execute('SELECT id_produto AS id, nome, marca, modelo, material_cabo AS cabo, tamanho, peso, tensao_eletrica AS tensao, estoque_minimo AS minimo FROM PRODUTO');
        const [produtoEdicaoRows] = await db.execute('SELECT id_produto AS id, nome, marca, modelo, material_cabo AS cabo, tamanho, peso, tensao_eletrica AS tensao, estoque_minimo AS minimo FROM PRODUTO WHERE id_produto = ?', [req.params.id]);
        
        res.render('cadastro', { 
            listaProdutos: produtosRows, 
            produtoEdicao: produtoEdicaoRows[0] 
        });
    } catch (err) {
        res.redirect('/produtos');
    }
});

app.post('/produtos/editar/:id', verificarAutenticacao, async (req, res) => {
    const { nome, marca, modelo, cabo, tamanho, tensao, minimo } = req.body;
    try {
        await db.execute(
            'UPDATE PRODUTO SET nome = ?, marca = ?, modelo = ?, material_cabo = ?, tamanho = ?, tensao_eletrica = ?, estoque_minimo = ? WHERE id_produto = ?',
            [nome, marca, modelo, cabo, tamanho, tensao, parseInt(minimo), req.params.id]
        );
        res.redirect('/produtos');
    } catch (err) {
        res.redirect('/produtos');
    }
});

app.get('/produtos/excluir/:id', verificarAutenticacao, async (req, res) => {
    try {
        //Primeiro Delete
        await db.execute('DELETE FROM ESTOQUE WHERE id_produto = ?', [req.params.id]);

        //Segundo Delete 
        await db.execute('DELETE FROM PRODUTO WHERE id_produto = ?', [req.params.id]);


        res.redirect('/produtos');
    } catch (err) {
        res.redirect('/produtos');
    }
});

// -------------------------------------------------------------
// ROTAS DO MÓDULO DE GESTÃO DE ESTOQUE (RF05, RF06, RF07)
// -------------------------------------------------------------
app.get('/estoque', verificarAutenticacao, async (req, res) => {
    try {
        const [rows] = await db.execute('SELECT id_produto AS id, nome, marca, qtd_atual AS qtd, estoque_minimo AS minimo FROM PRODUTO');
        
        // Mapeia injetando a regra de negócio para o HBS sinalizar o estoque mínimo visualmente
        let modificados = rows.map(p => ({ ...p, critico: p.qtd < p.minimo }));
        
        // Execução obrigatória do algoritmo Bubble Sort solicitado pela banca
        let ordenados = bubbleSortProdutos(modificados);
        
        res.render('estoque', { listaProdutos: ordenados });
    } catch (err) {
        res.render('estoque', { error: 'Erro ao carregar o painel de estoque.' });
    }
});

app.post('/estoque/movimentar', verificarAutenticacao, async (req, res) => {
    const { produtoId, tipo, quantidade } = req.body;
    const qtdMov = parseInt(quantidade);

    let errorMsg = null;
    let successMsg = null;

    try {
        // Busca as informações atuais do produto no MySQL
        const [prodRows] = await db.execute('SELECT id_produto AS id, nome, qtd_atual AS qtd, estoque_minimo AS minimo FROM PRODUTO WHERE id_produto = ?', [produtoId]);
        const prod = prodRows[0];

        if (prod) {
            let novaQtd = prod.qtd;

            if (tipo === 'Entrada') {
                novaQtd += qtdMov;
                successMsg = `Entrada de ${qtdMov} un. registrada para o item ${prod.nome}.`;
            } else if (tipo === 'Saída') {
                if (prod.qtd < qtdMov) {
                    errorMsg = `Erro: Estoque insuficiente! Saldo atual do item é ${prod.qtd} un.`;
                } else {
                    novaQtd -= qtdMov;
                    successMsg = `Saída de ${qtdMov} un. registrada com sucesso!`;
                    
                    // Dispara Alerta em Tempo de Execução se o saldo cair abaixo do mínimo (RF07)
                    if (novaQtd < prod.minimo) {
                        errorMsg = `⚠️ ALERTA: O item "${prod.nome}" atingiu o nível crítico de estoque (${novaQtd} un)!`;
                    }
                }
            }

            // Se não houve erros de quantidade insuficiente, atualiza o banco físico
            if (!errorMsg || tipo === 'Entrada' || (tipo === 'Saída' && prod.qtd >= qtdMov)) {
                await db.execute('UPDATE PRODUTO SET qtd_atual = ? WHERE id_produto = ?', [novaQtd, produtoId]);
            }
        }

        // Recarrega os dados atualizados aplicando o algoritmo de ordenação para a interface gráfica
        const [rows] = await db.execute('SELECT id_produto AS id, nome, marca, qtd_atual AS qtd, estoque_minimo AS minimo FROM PRODUTO');
        let modificados = rows.map(p => ({ ...p, critico: p.qtd < p.minimo }));
        let ordenados = bubbleSortProdutos(modificados);

        res.render('estoque', { listaProdutos: ordenados, error: errorMsg, success: successMsg });

    } catch (err) {
        console.error(err);
        res.render('estoque', { error: 'Falha ao processar movimentação no banco de dados.' });
    }
});

app.listen(3333, () => console.log('Servidor SAEP integrado ao MySQL rodando na porta 3000!'));