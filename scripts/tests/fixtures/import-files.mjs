/**
 * FILES OF THE SHAPE THE REAL PROGRAMS WRITE, with invented numbers and names, for scripts/tests/import-file.test.mjs and its
 * walk in the browser: the lines over the table, the second table under it, the columns with one name twice, and the marks of
 * a Greek bank. Written by hand from the published layout of each (2027-01-02); none is anybody's statement.
 */
export const MT5 = `<html><head><title>Trade History Report</title></head><body><table>
<tr><td colspan="14"><b>Trade History Report</b></td></tr><tr><th colspan="3">Name:</th><th colspan="10">Δοκιμαστικός Λογαριασμός</th></tr>
<tr><th colspan="14"><b>Positions</b></th></tr>
<tr bgcolor="#E5F0FC"><td><b>Time</b></td><td><b>Position</b></td><td><b>Symbol</b></td><td><b>Type</b></td><td class="hidden" colspan="8"></td><td><b>Volume</b></td><td><b>Price</b></td><td><b>S / L</b></td><td><b>T / P</b></td><td><b>Time</b></td><td><b>Price</b></td><td><b>Commission</b></td><td><b>Swap</b></td><td colspan="2"><b>Profit</b></td></tr>
<tr><td>2026.11.03 09:15:22</td><td>9001</td><td>EURUSD</td><td>buy</td><td class="hidden" colspan="8"></td><td>0.50</td><td>1.08520</td><td>1.08300</td><td>1.09000</td><td>2026.11.03 14:02:10</td><td>1.08810</td><td>-3.50</td><td>0.00</td><td colspan="2">145.00</td></tr>
<tr><td>2026.11.04 10:01:00</td><td>9002</td><td>XAUUSD</td><td>sell</td><td class="hidden" colspan="8"></td><td>0.10</td><td>2 701.40</td><td></td><td></td><td>2026.11.05 08:00:00</td><td>2 712.90</td><td>-1.00</td><td>-2.40</td><td colspan="2">-115.00</td></tr>
<tr><th colspan="14"><b>Orders</b></th></tr>
<tr><td><b>Open Time</b></td><td><b>Order</b></td><td><b>Symbol</b></td><td><b>Type</b></td><td><b>Volume</b></td><td><b>Price</b></td><td><b>S / L</b></td><td><b>T / P</b></td><td><b>Time</b></td><td><b>State</b></td><td><b>Comment</b></td></tr>
<tr><td>2026.11.03 09:15:22</td><td>7001</td><td>EURUSD</td><td>buy</td><td>0.50 / 0.50</td><td>market</td><td></td><td></td><td>2026.11.03 09:15:22</td><td>filled</td><td></td></tr>
<tr><th colspan="14"><b>Deals</b></th></tr>
<tr><td><b>Time</b></td><td><b>Deal</b></td><td><b>Symbol</b></td><td><b>Type</b></td><td><b>Direction</b></td><td><b>Volume</b></td><td><b>Price</b></td><td><b>Order</b></td><td><b>Commission</b></td><td><b>Fee</b></td><td><b>Swap</b></td><td><b>Profit</b></td><td><b>Balance</b></td><td><b>Comment</b></td></tr>
<tr><td>2026.11.03 09:15:22</td><td>1</td><td>EURUSD</td><td>buy</td><td>in</td><td>0.50</td><td>1.08520</td><td>7001</td><td>-3.50</td><td>0</td><td>0</td><td>0</td><td>10 000.00</td><td></td></tr>
</table></body></html>`;
export const MT4 = `<html><body><table><tr><td colspan=14><b>Closed Transactions:</b></td></tr>
<tr><td>Ticket</td><td nowrap>Open Time</td><td>Type</td><td>Size</td><td>Item</td><td>Price</td><td>S / L</td><td>T / P</td><td nowrap>Close Time</td><td>Price</td><td>Commission</td><td>Taxes</td><td>Swap</td><td>Profit</td></tr>
<tr><td>100</td><td>2026.10.01 08:00:00</td><td>balance</td><td colspan=10>Deposit</td><td>1 000.00</td></tr>
<tr><td>101</td><td>2026.10.02 11:20:00</td><td>sell</td><td>0.20</td><td>gbpusd</td><td>1.3050</td><td>0.0000</td><td>0.0000</td><td>2026.10.02 15:45:00</td><td>1.3010</td><td>0.00</td><td>0.00</td><td>0.30</td><td>80.00</td></tr>
<tr><td colspan=14><b>Open Trades:</b></td></tr>
<tr><td>Ticket</td><td>Open Time</td><td>Type</td><td>Size</td><td>Item</td><td>Price</td><td>S / L</td><td>T / P</td><td>Close Time</td><td>Price</td><td>Commission</td><td>Taxes</td><td>Swap</td><td>Profit</td></tr>
<tr><td>102</td><td>2026.10.03 09:00:00</td><td>buy</td><td>0.10</td><td>eurusd</td><td>1.0900</td><td>0</td><td>0</td><td></td><td>1.0910</td><td>0</td><td>0</td><td>0</td><td>10.00</td></tr></table></body></html>`;
export const IBKR = `Statement,Header,Field Name,Field Value
Statement,Data,Title,Activity Statement
Account Information,Header,Field Name,Field Value
Account Information,Data,Name,Δοκιμή
Trades,Header,DataDiscriminator,Asset Category,Currency,Symbol,Date/Time,Quantity,T. Price,C. Price,Proceeds,Comm/Fee,Basis,Realized P/L,MTM P/L,Code
Trades,Data,Order,Stocks,USD,AAPL,"2026-11-02, 10:31:05",100,189.5,190,-18950,-1,18951,0,50,O
Trades,Data,Order,Stocks,USD,AAPL,"2026-11-09, 15:12:44",-100,195.25,195,"19,525",-1.05,-18951,572.95,25,C
Trades,Data,Order,Stocks,USD,TSLA,"2026-11-10, 11:00:00",50,"1,310.5",300,"-65,525",-1,66000,"-1,474.5",0,C
Trades,SubTotal,,Stocks,USD,AAPL,,0,,,575,-2.05,0,572.95,75,
Trades,Total,,Stocks,USD,,,,,,,-3.05,,-901.55,,
Fees,Header,Subtitle,Currency,Date,Description,Amount
`;
export const T212 = `Action,Time,ISIN,Ticker,Name,No. of shares,Price / share,Currency (Price / share),Exchange rate,Result,Currency (Result),Total,Currency (Total)
Deposit,2026-09-01 08:00:00,,,,,,,,,,500.00,EUR
Market buy,2026-09-02 13:31:10,US0378331005,AAPL,Apple,2,190.10,USD,1.1,,,345.00,EUR
Market sell,2026-09-20 14:05:00,US0378331005,AAPL,Apple,2,201.00,USD,1.1,19.80,EUR,365.00,EUR
`;
export const BINANCE = `Date(UTC),Pair,Side,Price,Executed,Amount,Fee,Realized Profit
2026-12-01 10:11:12,BTCUSDT,BUY,95000,0.01,950,0.38,12.5
2026-12-02 22:00:00,ETHUSDT,SELL,3600,0.5,1800,0.72,-8.25
`;
/** A Greek bank's list of movements: its own lines over it, «;» between, out and in apart, commas for cents. */
export const BANK = `Κινήσεις λογαριασμού;;;;
IBAN:;GR00 0000 0000 0000;;;
;;;;
Ημερομηνία;Αιτιολογία;Χρέωση;Πίστωση;Υπόλοιπο
03/12/2026;ΔΕΗ ΛΟΓΑΡΙΑΣΜΟΣ;84,20;;1.915,80
04/12/2026;ΕΜΒΑΣΜΑ ΡΗΓΑ ΑΝΝΑ;;1.200,00;3.115,80
15/12/2026;ΕΝΟΙΚΙΟ;450,00;;2.665,80
`;
export const SIGNED_BANK = `Ημ/νία,Περιγραφή,Ποσό,Χ/Π
12/01/2026,Καφές,"3,20",Χ
12/02/2026,Τιμολόγιο 12,"150,00",Π
`;
export const CUSTOMERS = `Επωνυμία;Τηλέφωνο;Αξία;Κατάσταση
Φούρνος Ρήγα;2100000000;1.500,00;Θέλει προσφορά
Καφέ Μύλος;;;Τηλέφωνο την Τρίτη
`;
export const greek = (s) => Buffer.from([...s].map((c) => { const u = c.codePointAt(0); return u < 0x80 ? u : u === 0x384 ? 0xb4 : u === 0x386 ? 0xa2 : u >= 0x388 && u <= 0x3ce ? u - 0x2d0 : 0x3f; }));
