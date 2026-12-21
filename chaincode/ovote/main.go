package main

import (
	"log"
	"os"

	"github.com/hyperledger/fabric-chaincode-go/v2/shim"
	"github.com/hyperledger/fabric-contract-api-go/v2/contractapi"
)

func main() {
	cc, err := contractapi.NewChaincode(&Contract{})
	if err != nil {
		log.Panicf("create chaincode: %v", err)
	}
	// The isolated Docker rehearsal runs one external service per MSP.
	if id := os.Getenv("OVOTE_REHEARSAL_CCID"); id != "" {
		server := shim.ChaincodeServer{CCID: id, Address: "0.0.0.0:9999", CC: cc, TLSProps: shim.TLSProperties{Disabled: true}}
		log.Fatal(server.Start())
	}
	if err := cc.Start(); err != nil {
		log.Panicf("start chaincode: %v", err)
	}
}
