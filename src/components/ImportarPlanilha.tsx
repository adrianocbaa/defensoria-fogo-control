import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Upload, FileSpreadsheet, CheckCircle, AlertCircle } from 'lucide-react'
import { readExcelFile } from '@/lib/excelUtils'
import { prepararPlanilha, confirmarPrecos } from '@/lib/precoPlanilha'

interface Item {
  id: number;
  item: string;
  codigo: string;
  banco: string;
  descricao: string;
  und: string;
  quantidade: number;
  valorUnitario: number;
  valorUnitarioBruto: number; // Unitário original da planilha, sem desconto
  valorTotal: number;
  valorTotalSemDesconto: number; // Valor original da planilha (coluna I - Total sem Desconto)
  aditivo: { qnt: number; percentual: number; total: number };
  totalContrato: number;
  importado: boolean;
  nivel: number;
  ehAdministracaoLocal: boolean;
  ordem: number;
}

interface ImportarPlanilhaProps {
  onImportar: (dados: Item[], percentualDesconto: number) => void;
  onFechar: () => void;
  obraId?: string;
}

const ImportarPlanilha = ({ onImportar, onFechar, obraId }: ImportarPlanilhaProps) => {

  const [arquivo, setArquivo] = useState<File | null>(null)
  const [carregando, setCarregando] = useState(false)
  const [erro, setErro] = useState('')
  const [sucesso, setSucesso] = useState('')
  const [percentualDesconto, setPercentualDesconto] = useState<string>('')
  const [percentualBdi, setPercentualBdi] = useState<string>('')

  const handleFileChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    if (file) {
      if (file.type === 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' || 
          file.name.endsWith('.xlsx')) {
        setArquivo(file)
        setErro('')
      } else {
        setErro('Por favor, selecione um arquivo Excel (.xlsx)')
        setArquivo(null)
      }
    }
  }

  const processarPlanilha = async () => {
    if (!arquivo) {
      setErro('Por favor, selecione um arquivo')
      return
    }

    // Percentual de desconto é opcional - usado apenas para cálculos futuros de aditivos
    const descontoValue = percentualDesconto ? parseFloat(percentualDesconto) : 0
    if (percentualDesconto && (descontoValue < 0 || descontoValue > 100)) {
      setErro('Percentual de desconto deve ser entre 0 e 100')
      return
    }

    const bdiValue = percentualBdi ? parseFloat(percentualBdi) : 0
    if (percentualBdi && (bdiValue < 0 || bdiValue > 100)) {
      setErro('Percentual de BDI deve ser entre 0 e 100')
      return
    }

    setCarregando(true)
    setErro('')
    setSucesso('')

    try {
      const data = await arquivo.arrayBuffer()
      const jsonData = await readExcelFile(data)
      
      const { itens, avisos } = prepararPlanilha(jsonData, descontoValue, bdiValue)
      if (!confirmarPrecos(avisos)) return
      const dadosProcessados = itens.map((item, i) => ({
        ...item, id: i + 1, ordem: i + 1, nivel: item.item.split('.').length,
        aditivo: { qnt: 0, percentual: 0, total: 0 }, totalContrato: item.valorTotal,
        importado: true, ehAdministracaoLocal: false
      }))
      await onImportar(dadosProcessados, descontoValue)
      setSucesso(`${dadosProcessados.length} itens importados com sucesso!`)
      
      // Fechar o modal após 2 segundos
      setTimeout(() => {
        onFechar()
      }, 2000)

    } catch (error) {
      console.error('Erro ao processar planilha:', error)
      setErro(`Erro ao processar planilha: ${(error as Error).message}`)
    } finally {
      setCarregando(false)
    }
  }

  return (
    <Card className="w-full max-w-md mx-auto">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <FileSpreadsheet className="h-5 w-5" />
          Importar Planilha Excel
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <div>
          <label className="block text-sm font-medium mb-2">
            Selecione o arquivo Excel (.xlsx)
          </label>
          <Input
            type="file"
            accept=".xlsx"
            onChange={handleFileChange}
            className="cursor-pointer"
          />
        </div>

        <div>
          <label className="block text-sm font-medium mb-2">
            Percentual de Desconto (%) <span className="text-muted-foreground font-normal">(opcional)</span>
          </label>
          <Input
            type="number"
            min="0"
            max="100"
            step="0.01"
            value={percentualDesconto}
            onChange={(e) => setPercentualDesconto(e.target.value)}
            placeholder="Ex: 5.50"
            className="w-full"
          />
          <p className="text-xs text-muted-foreground mt-1">
            O sistema trunca o total bruto em centavos e depois aplica o desconto e trunca o total líquido.
          </p>
        </div>

        <div>
          <label className="block text-sm font-medium mb-2">
            Percentual de BDI (%) <span className="text-muted-foreground font-normal">(opcional)</span>
          </label>
          <Input
            type="number"
            min="0"
            max="100"
            step="0.01"
            value={percentualBdi}
            onChange={(e) => setPercentualBdi(e.target.value)}
            placeholder="Ex: 25.00"
            className="w-full"
          />
          <p className="text-xs text-muted-foreground mt-1">
            Preencha somente se a planilha trouxer o valor unitário ORIGINAL (sem BDI). Se houver unitário com BDI, ele será usado sem aplicar BDI novamente.
          </p>
        </div>

        {erro && (
          <Alert variant="destructive">
            <AlertCircle className="h-4 w-4" />
            <AlertDescription>{erro}</AlertDescription>
          </Alert>
        )}

        {sucesso && (
          <Alert>
            <CheckCircle className="h-4 w-4" />
            <AlertDescription>{sucesso}</AlertDescription>
          </Alert>
        )}

        <div className="text-sm text-muted-foreground">
          <p className="font-medium mb-1">Colunas obrigatórias:</p>
          <ul className="text-xs space-y-1">
            <li>• Item</li>
            <li>• Código (ou Código Banco)</li>
            <li>• Descrição</li>
            <li>• Und</li>
            <li>• Quant.</li>
            <li>• Valor Unit com BDI (preferencial)</li>
            <li>• Total</li>
          </ul>
          <p className="text-xs mt-2 italic text-green-600 dark:text-green-400">
            ✓ Se informado desconto, será aplicado usando TRUNCAR. Valores originais ficam salvos em "Total sem Desconto".
          </p>
        </div>

        <div className="flex gap-2">
          <Button 
            onClick={processarPlanilha} 
            disabled={!arquivo || carregando}
            className="flex-1"
          >
            {carregando ? (
              <>
                <Upload className="h-4 w-4 mr-2 animate-spin" />
                Processando...
              </>
            ) : (
              <>
                <Upload className="h-4 w-4 mr-2" />
                Importar
              </>
            )}
          </Button>
          <Button variant="outline" onClick={onFechar}>
            Cancelar
          </Button>
        </div>
      </CardContent>
    </Card>
  )
}

export default ImportarPlanilha