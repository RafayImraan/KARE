// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @notice Unaudited testnet prototype; no gateway fee and no cross-chain routing.
/// @dev Invoices are created by their recipient. ERC-20 transfers go directly from payer
/// to merchant; fee-on-transfer tokens are rejected when received amount differs.
contract KareSettlement {
    struct Invoice { address payable merchant; uint256 amount; uint64 expiry; bool paid; address token; bool cancelled; }
    mapping(bytes32 => Invoice) public invoices;
    event InvoiceCreated(bytes32 indexed id, address indexed merchant, uint256 amount, uint64 expiry, address token);
    event PaymentSettled(bytes32 indexed id, address indexed merchant, address indexed payer, uint256 amount, address token);
    event InvoiceCancelled(bytes32 indexed id, address indexed merchant);
    error InvalidInvoice(); error AlreadyExists(); error NotPayable(); error TransferFailed();
    function createInvoice(bytes32 id, uint256 amount, uint64 expiry) external {
        _create(id,amount,expiry,address(0));
    }
    function createTokenInvoice(bytes32 id, uint256 amount, uint64 expiry, address token) external {
        if(token == address(0) || token.code.length == 0) revert InvalidInvoice();
        _create(id,amount,expiry,token);
    }
    function _create(bytes32 id, uint256 amount, uint64 expiry, address token) private {
        if (id == bytes32(0) || amount == 0 || expiry <= block.timestamp) revert InvalidInvoice();
        if (invoices[id].merchant != address(0)) revert AlreadyExists();
        invoices[id] = Invoice(payable(msg.sender), amount, expiry, false, token, false);
        emit InvoiceCreated(id, msg.sender, amount, expiry, token);
    }
    function cancelInvoice(bytes32 id) external {
        Invoice storage invoice = invoices[id];
        if (invoice.merchant == address(0) || invoice.merchant != msg.sender || invoice.paid || invoice.cancelled) revert NotPayable();
        invoice.cancelled = true;
        emit InvoiceCancelled(id, msg.sender);
    }
    function pay(bytes32 id) external payable {
        Invoice storage invoice = invoices[id];
        if (invoice.merchant == address(0) || invoice.paid || invoice.cancelled || block.timestamp > invoice.expiry || invoice.token != address(0) || msg.value != invoice.amount) revert NotPayable();
        invoice.paid = true;
        (bool success,) = invoice.merchant.call{value: msg.value}("");
        if (!success) revert TransferFailed();
        emit PaymentSettled(id, invoice.merchant, msg.sender, msg.value, address(0));
    }
    function payToken(bytes32 id) external {
        Invoice storage invoice = invoices[id];
        if (invoice.merchant == address(0) || invoice.paid || invoice.cancelled || block.timestamp > invoice.expiry || invoice.token == address(0)) revert NotPayable();
        invoice.paid = true;
        uint256 beforeBalance = _balance(invoice.token, invoice.merchant);
        (bool ok, bytes memory result) = invoice.token.call(abi.encodeWithSignature("transferFrom(address,address,uint256)", msg.sender, invoice.merchant, invoice.amount));
        if (!ok || (result.length != 0 && (result.length != 32 || !abi.decode(result,(bool))))) revert TransferFailed();
        uint256 afterBalance = _balance(invoice.token, invoice.merchant);
        if (afterBalance < beforeBalance || afterBalance-beforeBalance != invoice.amount) revert TransferFailed();
        emit PaymentSettled(id, invoice.merchant, msg.sender, invoice.amount, invoice.token);
    }
    function _balance(address token, address owner) private view returns (uint256) {
        (bool ok, bytes memory result) = token.staticcall(abi.encodeWithSignature("balanceOf(address)", owner));
        if (!ok || result.length != 32) revert TransferFailed();
        return abi.decode(result,(uint256));
    }
}
