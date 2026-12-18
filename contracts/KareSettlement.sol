// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @notice Testnet prototype. Invoices are created by the recipient; no custody or gateway fee.
/// @dev This contract has not been audited. Native-token settlement only, not a bridge.
contract KareSettlement {
    struct Invoice { address payable merchant; uint256 amount; uint64 expiry; bool paid; }
    mapping(bytes32 => Invoice) public invoices;
    event InvoiceCreated(bytes32 indexed id, address indexed merchant, uint256 amount, uint64 expiry);
    event PaymentSettled(bytes32 indexed id, address indexed merchant, address indexed payer, uint256 amount);
    error InvalidInvoice(); error AlreadyExists(); error NotPayable(); error TransferFailed();
    function createInvoice(bytes32 id, uint256 amount, uint64 expiry) external {
        if (id == bytes32(0) || amount == 0 || expiry <= block.timestamp) revert InvalidInvoice();
        if (invoices[id].merchant != address(0)) revert AlreadyExists();
        invoices[id] = Invoice(payable(msg.sender), amount, expiry, false);
        emit InvoiceCreated(id, msg.sender, amount, expiry);
    }
    function pay(bytes32 id) external payable {
        Invoice storage invoice = invoices[id];
        if (invoice.merchant == address(0) || invoice.paid || block.timestamp > invoice.expiry || msg.value != invoice.amount) revert NotPayable();
        invoice.paid = true;
        (bool success,) = invoice.merchant.call{value: msg.value}("");
        if (!success) revert TransferFailed();
        emit PaymentSettled(id, invoice.merchant, msg.sender, msg.value);
    }
}
