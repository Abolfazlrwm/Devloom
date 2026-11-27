const express = require('express');

const app = express();

app.get('/', (req, res) => {
  res.send('node-basic fixture');
});

app.listen(3000);
