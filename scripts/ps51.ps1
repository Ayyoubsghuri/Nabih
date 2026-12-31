param($dir)
$files = @(Get-ChildItem -LiteralPath $dir -Filter *.ps1 | ForEach-Object { $_.FullName })
# Windows PowerShell 5.1: a comma inside [ ] straight in the arguments of a method ends the argument, unless ( ) stand between.
$bad = 0
foreach ($f in $files) {
  $t=$null;$e=$null; $ast=[System.Management.Automation.Language.Parser]::ParseFile($f,[ref]$t,[ref]$e)
  if ($e) { $e | % { "$f $($_.Extent.StartLineNumber) $($_.Message)" }; $bad++ }
  $all=$ast.FindAll({param($n) $n -is [System.Management.Automation.Language.IndexExpressionAst] -and $n.Index -is [System.Management.Automation.Language.ArrayLiteralAst]},$true)
  foreach($n in $all){ $p=$n; while($p.Parent){ $c=$p; $p=$p.Parent
    if($p -is [System.Management.Automation.Language.ParenExpressionAst]){break}
    if($p -is [System.Management.Automation.Language.StatementBlockAst] -and $p.Parent -isnot [System.Management.Automation.Language.SubExpressionAst]){break}
    if($p -is [System.Management.Automation.Language.InvokeMemberExpressionAst] -and $p.Arguments -contains $c){ "$f $($n.Extent.StartLineNumber): $($p.Extent.Text)"; $bad++; break } } }
  # Words 5.1 does not know.
  $t | ? { $_.Kind -in 'QuestionQuestion','QuestionQuestionEquals','QuestionDot','QuestionLBracket','AndAnd','OrOr','QuestionMark' } | % { "$f $($_.Extent.StartLineNumber): $($_.Text)"; $bad++ }
}
"found $bad"
